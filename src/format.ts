import type { Currency, Job } from './client.js';

export function credits(amount: number | undefined, currency: Currency | string | undefined): string {
  const n = amount ?? 0;
  const unit = currency === 'video_credits' ? 'video credit' : 'AI credit';
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** Fixed-width table without dependencies. */
export function table(head: string[], rows: string[][]): string {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]!))).join('  ').trimEnd();
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().replace('T', ' ').slice(0, 16);
}

export function jobLines(job: Job): string[] {
  const lines = [
    `Job:      ${job.id}`,
    `Kind:     ${job.kind} · ${job.model}`,
    `Status:   ${job.status}${typeof job.progress === 'number' && job.status === 'running' ? ` (${job.progress}%)` : ''}`,
  ];
  if (job.status === 'complete' || job.credits) lines.push(`Charged:  ${credits(job.credits, job.currency)}`);
  else if (job.credits_quoted) lines.push(`Quoted:   up to ${credits(job.credits_quoted, job.currency)}`);
  if (job.error?.code) lines.push(`Error:    ${job.error.code}${job.error.refunded ? ' (credits refunded)' : ''}`);
  if (job.output?.url) lines.push(`Result:   ${job.output.url}`, `          link expires in ${Math.round((job.output.expires_in ?? 3600) / 60)} min`);
  if (job.created_at) lines.push(`Created:  ${shortDate(job.created_at)}`);
  return lines;
}
