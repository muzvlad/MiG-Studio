const jobId = process.argv[2];
const base = 'http://127.0.0.1:3210';
const started = Date.now();

const terminal = new Set(['completed', 'failed', 'cancelled', 'canceled']);

let previous = '';
let lastLogFetch = 0;

while (true) {
  const response = await fetch(`${base}/api/v1/jobs/${jobId}`, {
    headers: { 'X-Mig-Request': '1' },
  });
  const job = await response.json();
  const elapsed = Math.round((Date.now() - started) / 1000);

  const line = `${new Date().toISOString()} elapsed=${elapsed}s status=${job.status} progress=${job.progress ?? '-'} attempts=${job.attempts ?? '-'} error=${job.errorCode ?? job.error?.code ?? '-'}`;
  if (line !== previous) {
    console.log(line);
    previous = line;
  }

  if (Date.now() - lastLogFetch > 30_000) {
    lastLogFetch = Date.now();
    try {
      const logs = await fetch(`${base}/api/v1/jobs/${jobId}/logs`, {
        headers: { 'X-Mig-Request': '1' },
      });
      const body = await logs.json();
      const items = Array.isArray(body) ? body : (body.items ?? []);
      for (const item of items.slice(-4)) {
        console.log(
          `  log[${item.createdAt ?? item.at ?? ''}] ${item.level ?? ''} ${item.message ?? item.text ?? JSON.stringify(item)}`,
        );
      }
    } catch (error) {
      console.log(`  log fetch failed: ${error.message}`);
    }
  }

  if (terminal.has(String(job.status).toLowerCase())) {
    console.log(`FINAL ${JSON.stringify(job)}`);
    break;
  }

  if (elapsed > 4200) {
    console.log(`WATCH TIMEOUT after ${elapsed}s, status=${job.status}`);
    break;
  }

  await new Promise((resolve) => setTimeout(resolve, 5000));
}
