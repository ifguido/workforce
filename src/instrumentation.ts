// Starts the work engine once per server process (Node runtime only, never during build).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startEngine } = await import("./server/work/engine");
  startEngine();
}
