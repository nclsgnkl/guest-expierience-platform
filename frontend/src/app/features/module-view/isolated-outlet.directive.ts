import {
  ComponentRef,
  Directive,
  ErrorHandler,
  ViewContainerRef,
  afterEveryRender,
  effect,
  inject,
  input,
  signal,
  untracked,
  type Type,
} from '@angular/core';

/**
 * Like `NgComponentOutlet`, for a component that may fail without taking its
 * surroundings with it. Angular has no error boundary: an error while a view is
 * created or refreshed aborts that whole pass, so that everything after it on
 * the screen is not drawn, in this pass and in every later one. This component
 * is therefore detached and refreshed here, after each pass, where an error
 * can be caught.
 *
 * One that fails is taken away (`broken`) and made anew with the next inputs,
 * except when it cannot even be created. Not covered: what it changes in an
 * after-render hook of its own shows with the next pass only.
 */
@Directive({ selector: '[appIsolatedOutlet]', exportAs: 'isolatedOutlet' })
export class IsolatedOutletDirective {
  /** One component for the lifetime of this directive. */
  readonly component = input.required<Type<unknown>>({ alias: 'appIsolatedOutlet' });
  readonly inputs = input.required<Readonly<Record<string, unknown>>>();

  private readonly _broken = signal(false);
  /** Nothing is shown, the component failed. */
  readonly broken = this._broken.asReadonly();

  private readonly container = inject(ViewContainerRef);
  private readonly errors = inject(ErrorHandler);
  private view: ComponentRef<unknown> | null = null;
  private created = true;

  constructor() {
    effect(() => {
      const inputs = this.inputs();
      const component = this.component();
      untracked(() => this.update(component, inputs));
    });
    afterEveryRender({ write: () => this.refresh() });
  }

  private update(component: Type<unknown>, inputs: Readonly<Record<string, unknown>>): void {
    if (!this.created) {
      return;
    }
    this.attempt(() => {
      if (this.view === null) {
        this.created = false;
        this.view = this.container.createComponent(component);
        this.created = true;
        this.view.changeDetectorRef.detach();
      }
      for (const [name, value] of Object.entries(inputs)) {
        this.view.setInput(name, value);
      }
    });
  }

  private refresh(): void {
    const view = this.view;
    if (view !== null && this.attempt(() => view.changeDetectorRef.detectChanges())) {
      this._broken.set(false);
    }
  }

  private attempt(work: () => void): boolean {
    try {
      work();
      return true;
    } catch (error) {
      this.view = null;
      try {
        this.container.clear();
      } catch {
        // it does not even go without an error; its nodes are gone all the same
      }
      if (!untracked(this._broken)) {
        this._broken.set(true);
        this.errors.handleError(error);
      }
      return false;
    }
  }
}
