export function formatScheduleDate(value, language, format) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const locale = language === 'ro' ? 'ro-RO' : 'en-GB';
  if (format === 'long') return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(date);
  if (format === 'numeric') return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(date);
  const parts = new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const part = type => parts.find(value => value.type === type)?.value ?? '';
  return `${part('day')} ${part('month').replace(/\.$/, '').toLocaleUpperCase(locale)} ${part('hour')}:${part('minute')}`;
}
