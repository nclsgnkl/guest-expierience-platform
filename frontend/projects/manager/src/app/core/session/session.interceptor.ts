import {
  HttpErrorResponse,
  HttpEvent,
  HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, defer, from, switchMap, tap, throwError } from 'rxjs';

import { SAVES_NOTHING, SessionService, WITHOUT_LOGIN } from './session.service';

/**
 * Gives every request the token. One that the box refuses for its token waits for the login over
 * the page and is sent again: the box did nothing with it, so that is safe for changes too. After a login of
 * another user it fails instead.
 */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionService);
  const waits = !request.context.get(WITHOUT_LOGIN);
  const isChange = request.method !== 'GET' && !request.context.get(SAVES_NOTHING);
  const page = session.page();

  const send = (): Observable<HttpEvent<unknown>> => {
    const token = session.currentToken();
    if (!token && waits && session.signedIn()) {
      return afterLogin(unauthorized());
    }
    return next(
      token ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request,
    ).pipe(
      tap((event) => {
        const expires = event instanceof HttpResponse && event.headers.get('GXP-Token-Expires');
        if (expires && token && token === session.currentToken()) {
          session.extended(expires);
        }
      }),
      catchError((error: unknown) => {
        if (!token || !waits || !(error instanceof HttpErrorResponse) || error.status !== 401) {
          return throwError(() => error);
        }
        session.refused(token);
        return afterLogin(error);
      }),
    );
  };

  const afterLogin = (error: HttpErrorResponse): Observable<HttpEvent<unknown>> =>
    defer(() => from(session.renewed(isChange))).pipe(
      switchMap((again) => (again && page === session.page() ? send() : throwError(() => error))),
    );

  const unauthorized = () => new HttpErrorResponse({ status: 401, url: request.url });

  return defer(send);
};
