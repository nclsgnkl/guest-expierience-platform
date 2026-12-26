import { HttpContext, HttpContextToken } from '@angular/common/http';
import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { ManagerAuthService, SystemService } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

/** On a request that is answered as it is, without a login in between. */
export const WITHOUT_LOGIN = new HttpContextToken(() => false);

/** On a request that saves nothing, whatever its method: the login must not promise to save. */
export const SAVES_NOTHING = new HttpContextToken(() => false);

/** Why somebody has to log in again over the open page. */
export type SessionEnd = 'idle' | 'ended' | 'changed';

const WARN_BEFORE_MS = 2 * 60_000;
/** Typing keeps the session alive, but asks the box no more often than this. */
const EXTEND_EVERY_MS = 2 * 60_000;
const EXTEND_RETRY_MS = 15_000;

interface Renewal {
  readonly done: Promise<boolean>;
  readonly settle: (sameUser: boolean) => void;
}

/**
 * Who is logged in. The token lives in this object alone, so a reload means logging in again.
 *
 * Every request extends the session on the box (`session.interceptor.ts`). When it has ended,
 * the page stays, requests wait, and after a login of the same user they are sent again.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(ManagerAuthService);
  private readonly system = inject(SystemService);
  private readonly document = inject(DOCUMENT);

  private readonly phase = signal<'out' | 'in' | 'over' | 'changing'>('out');
  private readonly account = signal<string | undefined>(undefined);
  private readonly reason = signal<SessionEnd>('ended');
  private readonly waitingChanges = signal(0);
  private readonly leftMinutes = signal<number | undefined>(undefined);
  private readonly loginCount = signal(0);
  private readonly pageCount = signal(0);

  private token: string | undefined;
  private renewal: Renewal | undefined;
  private idleMs = 0;
  /** By the clock of this device. */
  private expiresAt = 0;
  private extendFrom = 0;
  private clockOffset = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly user = this.account.asReadonly();
  readonly end = this.reason.asReadonly();
  /** False only without anybody: with an ended session the page stays open. */
  readonly signedIn = computed(() => this.phase() !== 'out');
  readonly needsLogin = computed(() => this.phase() === 'over');
  /** Whether a change waits to be sent after the login. */
  readonly changeWaiting = computed(() => this.waitingChanges() > 0);
  /** Set during the last two minutes. */
  readonly minutesLeft = this.leftMinutes.asReadonly();
  /** Rises with every login: what a page shows may be old by then. */
  readonly logins = this.loginCount.asReadonly();
  /** Rises when another user logs in: whatever the page held is to be thrown away. */
  readonly page = this.pageCount.asReadonly();

  constructor() {
    this.document.addEventListener('input', () => this.typed());
    // timers rest while the device sleeps
    this.document.addEventListener('visibilitychange', () => this.watch());
  }

  get idleMinutes(): number {
    return Math.round(this.idleMs / 60_000);
  }

  /** The time by the clock of the box, which the times of stays and screens come from. */
  now(): Date {
    return new Date(Date.now() + this.clockOffset);
  }

  async login(username: string, password: string): Promise<void> {
    const answer = await firstValueFrom(
      this.auth.managerLogin(
        { username: username.trim().toLowerCase(), password },
        'body',
        false,
        this.alone(),
      ),
    );
    const sameUser = answer.username === this.account();
    this.token = answer.token;
    this.idleMs = answer.idleTimeoutSeconds * 1000;
    this.account.set(answer.username);
    this.phase.set('in');
    this.extended(answer.expiresAt);
    if (!sameUser) {
      this.pageCount.update((count) => count + 1);
    }
    this.loginCount.update((count) => count + 1);
    this.settle(sameUser);
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.auth.managerLogout('body', false, this.alone()));
    } catch {
      // the box forgets the session by itself after the idle time
    }
    this.token = undefined;
    this.account.set(undefined);
    this.phase.set('out');
    this.watch();
    this.settle(false);
  }

  /** The box ends all sessions of the account with it, so this logs in again with the new password. */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(this.auth.changeManagerPassword({ currentPassword, newPassword }));
    this.interrupt('changing');
    try {
      await this.login(this.account()!, newPassword);
    } catch {
      this.reason.set('changed');
      this.phase.set('over');
    }
  }

  /** Asks the box for something small, which extends the session like every request. */
  stay(): void {
    this.extendFrom = Date.now() + EXTEND_RETRY_MS;
    this.system.getSystemInfo().subscribe({ error: () => undefined });
  }

  // ---- for the interceptor

  currentToken(): string | undefined {
    return this.token;
  }

  /** The box answered: the session runs from now on. */
  extended(expires: string): void {
    this.clockOffset = Date.parse(expires) - this.idleMs - Date.now();
    this.expiresAt = Date.now() + this.idleMs;
    this.extendFrom = Date.now() + EXTEND_EVERY_MS;
    this.watch();
  }

  /** The box refused this token. Nothing happens when there is a newer one by now. */
  refused(token: string): void {
    if (token === this.token) {
      this.over(Date.now() >= this.expiresAt ? 'idle' : 'ended');
    }
  }

  /** Resolves after the next login; false when the request must not be sent any more. */
  async renewed(isChange: boolean): Promise<boolean> {
    if (this.phase() === 'in' || this.phase() === 'out') {
      return this.phase() === 'in';
    }
    const waiting = isChange ? 1 : 0;
    this.waitingChanges.update((count) => count + waiting);
    try {
      return await this.renewal!.done;
    } finally {
      this.waitingChanges.update((count) => count - waiting);
    }
  }

  // ----

  private alone(): { context: HttpContext } {
    return { context: new HttpContext().set(WITHOUT_LOGIN, true) };
  }

  private typed(): void {
    if (this.phase() === 'in' && Date.now() >= this.extendFrom) {
      this.stay();
    }
  }

  private over(reason: SessionEnd): void {
    this.reason.set(reason);
    this.interrupt('over');
  }

  private interrupt(phase: 'over' | 'changing'): void {
    this.token = undefined;
    if (!this.renewal) {
      let settle!: (sameUser: boolean) => void;
      const done = new Promise<boolean>((resolve) => (settle = resolve));
      this.renewal = { done, settle };
    }
    this.phase.set(phase);
    this.watch();
  }

  private settle(sameUser: boolean): void {
    this.renewal?.settle(sameUser);
    this.renewal = undefined;
  }

  /** Warns shortly before the end and ends the session by the clock, without asking the box. */
  private watch(): void {
    clearTimeout(this.timer);
    if (this.phase() !== 'in') {
      this.leftMinutes.set(undefined);
      return;
    }
    const left = this.expiresAt - Date.now();
    if (left <= 0) {
      this.over('idle');
      return;
    }
    const warn = left <= WARN_BEFORE_MS;
    this.leftMinutes.set(warn ? Math.ceil(left / 60_000) : undefined);
    this.timer = setTimeout(
      () => this.watch(),
      warn ? left % 60_000 || 60_000 : left - WARN_BEFORE_MS,
    );
  }
}
