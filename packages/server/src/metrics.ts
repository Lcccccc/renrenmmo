/** 固定大小的毫秒直方图。写入不分配对象，读统计时才计算分位数。 */
export class Durations {
  private readonly bins = new Uint32Array(1002);
  private count = 0;
  private max = 0;
  add(ms: number): void {
    this.bins[Math.min(1001, Math.max(0, Math.ceil(ms)))]++;
    this.max = Math.max(ms, this.max);
    this.count++;
  }
  read() {
    const quantile = (fraction: number) => {
      if (!this.count) return 0;
      const rank = Math.ceil(fraction * this.count);
      let n = 0;
      for (let i = 0; i < this.bins.length; i++) if ((n += this.bins[i]) >= rank) return i === 1001 ? Math.ceil(this.max) : i;
      return 0;
    };
    return { count: this.count, p95: quantile(0.95), p99: quantile(0.99), max: Math.round(this.max * 100) / 100 };
  }
  histogram(): [number, number][] {
    const result: [number, number][] = [];
    for (let i = 0; i < this.bins.length; i++) if (this.bins[i]) result.push([i, this.bins[i]]);
    return result;
  }
}
