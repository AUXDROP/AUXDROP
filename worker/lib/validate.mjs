// Shape check for POST /jobs (the body is already HMAC-verified; this guards against app/worker version drift).
const isUrl = (v) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateJob(j) {
  if (!j || typeof j !== "object") return "Body must be an object";
  if (!UUID.test(j.jobId ?? "")) return "jobId must be a UUID";
  if (j.kind !== "preview" && j.kind !== "analyze") return "kind must be preview or analyze";
  if (!j.target || !Number.isFinite(j.target.integratedLufs) || !Number.isFinite(j.target.truePeakDb)) return "target is required";
  if (j.target.integratedLufs < -30 || j.target.integratedLufs > -5 || j.target.truePeakDb < -9 || j.target.truePeakDb > 0) return "target out of range";
  if (!isUrl(j.input?.url)) return "input.url is required";
  if (!isUrl(j.callbackUrl)) return "callbackUrl is required";
  if (j.kind === "preview" && !isUrl(j.outputs?.mp3?.url)) return "outputs.mp3.url is required for previews";
  for (const k of ["mp3", "opus"]) {
    const o = j.outputs?.[k];
    if (o && (!isUrl(o.url) || typeof o.contentType !== "string")) return `outputs.${k} is invalid`;
  }
  return null;
}
