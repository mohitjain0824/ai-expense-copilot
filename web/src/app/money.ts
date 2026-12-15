import { Pipe, PipeTransform } from '@angular/core';

/** Integer paise as Indian rupees, e.g. "Rs 1,57,374". Paise show only when there are some. */
export function formatRupees(paise: number): string {
  const digits = paise % 100 === 0 ? 0 : 2;
  const amount = (Math.abs(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${paise < 0 ? '-' : ''}Rs ${amount}`;
}

@Pipe({ name: 'rupees' })
export class RupeesPipe implements PipeTransform {
  transform(paise: number): string {
    return formatRupees(paise);
  }
}
