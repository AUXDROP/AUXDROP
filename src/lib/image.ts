/** SVG seed art and local-demo uploads (same-origin API route) bypass the image optimizer. */
export function skipOptimizer(url: string): boolean {
  return url.endsWith(".svg") || url.startsWith("/api/");
}
