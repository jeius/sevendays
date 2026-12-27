import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Sanitized Playwright reporter: keeps only test titles and pass/fail/skip
// statuses, never errors, URLs, traces, screenshots or attachment paths.
export default class StatusReporter {
  constructor(options = {}) {
    this.outputFile = options.outputFile ?? 'playwright-report/status.json';
    this.tests = [];
  }

  normalizeStatus(status) {
    if (status === 'passed' || status === 'skipped') return status;
    return 'failed';
  }

  onTestEnd(test, result) {
    this.tests.push({
      title: typeof test.title === 'string' ? test.title : '',
      status: this.normalizeStatus(result.status),
    });
  }

  async onEnd(result) {
    mkdirSync(dirname(this.outputFile), { recursive: true });
    const passed = this.tests.filter((test) => test.status === 'passed').length;
    const failed = this.tests.filter((test) => test.status === 'failed').length;
    const skipped = this.tests.filter((test) => test.status === 'skipped').length;
    const status =
      result?.status === 'passed' || result?.status === 'interrupted'
        ? result.status
        : result?.status === 'failed'
          ? 'failed'
          : failed > 0
            ? 'failed'
            : 'passed';
    writeFileSync(
      this.outputFile,
      `${JSON.stringify(
        {
          status,
          total: this.tests.length,
          passed,
          failed,
          skipped,
          tests: this.tests,
        },
        null,
        2
      )}\n`
    );
  }
}
