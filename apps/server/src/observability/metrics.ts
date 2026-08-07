/**
 * Small in-process metrics registry. It deliberately has no network client or
 * exporter dependency; `/metrics` can be scraped by an existing platform
 * agent and the registry resets with the process, which is appropriate for a
 * single-process deployment.
 */
export type MetricLabels = Record<string, string | number | undefined>;

interface MetricValue {
  value: number;
  sum: number;
  count: number;
}

function labelsKey(labels: MetricLabels): string {
  return Object.entries(labels)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value).replace(/[,\n\r]/g, '_')}`)
    .join(',');
}

function escapeLabel(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
}

export class MetricsRegistry {
  private readonly counters = new Map<string, MetricValue>();
  private readonly histograms = new Map<string, MetricValue>();
  private readonly gauges = new Map<string, number>();

  increment(name: string, labels: MetricLabels = {}, value = 1): void {
    const key = `${name}|${labelsKey(labels)}`;
    const current = this.counters.get(key) ?? { value: 0, sum: 0, count: 0 };
    current.value += value;
    this.counters.set(key, current);
  }

  observe(name: string, value: number, labels: MetricLabels = {}): void {
    const key = `${name}|${labelsKey(labels)}`;
    const current = this.histograms.get(key) ?? { value: 0, sum: 0, count: 0 };
    current.sum += value;
    current.count += 1;
    this.histograms.set(key, current);
  }

  setGauge(name: string, value: number, labels: MetricLabels = {}): void {
    this.gauges.set(`${name}|${labelsKey(labels)}`, value);
  }

  addGauge(name: string, delta: number, labels: MetricLabels = {}): void {
    const key = `${name}|${labelsKey(labels)}`;
    this.gauges.set(key, (this.gauges.get(key) ?? 0) + delta);
  }

  snapshot(): { counters: Record<string, number>; gauges: Record<string, number>; histograms: Record<string, { sum: number; count: number }> } {
    return {
      counters: Object.fromEntries([...this.counters].map(([key, value]) => [key, value.value])),
      gauges: Object.fromEntries(this.gauges),
      histograms: Object.fromEntries([...this.histograms].map(([key, value]) => [key, { sum: value.sum, count: value.count }])),
    };
  }

  prometheus(): string {
    const lines: string[] = [];
    for (const [key, metric] of this.counters) {
      const [name, encodedLabels] = key.split('|');
      lines.push(`${name}${formatLabels(encodedLabels)} ${metric.value}`);
    }
    for (const [key, metric] of this.histograms) {
      const [name, encodedLabels] = key.split('|');
      lines.push(`${name}_count${formatLabels(encodedLabels)} ${metric.count}`);
      lines.push(`${name}_sum${formatLabels(encodedLabels)} ${metric.sum}`);
    }
    for (const [key, value] of this.gauges) {
      const [name, encodedLabels] = key.split('|');
      lines.push(`${name}${formatLabels(encodedLabels)} ${value}`);
    }
    return `${lines.join('\n')}\n`;
  }

  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
  }
}

function formatLabels(encoded: string | undefined): string {
  if (!encoded) return '';
  const values = encoded.split(',').filter(Boolean).map((pair) => {
    const index = pair.indexOf('=');
    return `${pair.slice(0, index)}="${escapeLabel(pair.slice(index + 1))}"`;
  });
  return values.length ? `{${values.join(',')}}` : '';
}

export const metrics = new MetricsRegistry();
