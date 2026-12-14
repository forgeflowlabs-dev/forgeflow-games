export function applyOv(cfg: any, tune: any): void {
  const raw = process.env.BT_VS_OVERRIDE;
  if (!raw) return;
  const roots: Record<string, any> = { VS: cfg.VS, VSX: tune.VSX };
  for (const [path, val] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) {
    const parts = path.split('.');
    let o = roots[parts[0]];
    for (let i = 1; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
  }
}
