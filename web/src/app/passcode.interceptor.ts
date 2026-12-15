import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { API_URL } from './api-url';
import { PasscodeService } from './passcode.service';

export const passcodeInterceptor: HttpInterceptorFn = (req, next) => {
  // Never send the passcode anywhere but our own API.
  if (!req.url.startsWith(`${API_URL}/`)) return next(req);

  const passcodes = inject(PasscodeService);
  const passcode = passcodes.passcode();
  const request = passcode ? req.clone({ setHeaders: { 'x-pilot-passcode': passcode } }) : req;

  return next(request).pipe(
    tap({
      error: (error: unknown) => {
        if (!(error instanceof HttpErrorResponse)) return;
        if (error.status === 401) passcodes.reject();
        // Too many wrong guesses. The daily limit is also a 429, but keeps the passcode.
        if (error.status === 429 && error.error?.lockedOut) passcodes.reject(error.error.error);
      },
    }),
  );
};
