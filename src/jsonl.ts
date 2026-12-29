import {
  appendFileSync, chmodSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, renameSync, statSync, writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

/** Only the owner may read these files: they hold phone numbers and customer messages. */
const PRIVATE = 0o600;

/**
 * An append-only JSON-lines file that several processes can share. Each one appends, and
 * readNew() returns what was added since its last call, by this process or another one:
 * a STOP received by the instance behind Claude also has to block the one behind Cursor.
 */
export class JsonlFile {
  private offset = 0;
  private inode = -1;

  constructor(readonly path: string) {
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      if (existsSync(path)) {
        chmodSync(path, PRIVATE);
        this.endLastLine();
      }
    } catch {
      /* read-only file: reading still works, and a write reports its own error */
    }
  }

  /** A crash can leave half a line behind; close it so the next record isn't glued to it. */
  private endLastLine(): void {
    const { size } = statSync(this.path);
    if (size === 0) return;
    const fd = openSync(this.path, "r");
    const last = Buffer.alloc(1);
    try {
      readSync(fd, last, 0, 1, size - 1);
    } finally {
      closeSync(fd);
    }
    if (last[0] !== 10) appendFileSync(this.path, "\n");
  }

  append(record: object): void {
    appendFileSync(this.path, `${JSON.stringify(record)}\n`, { mode: PRIVATE });
  }

  readNew<T>(): T[] {
    let fd: number;
    try {
      fd = openSync(this.path, "r");
    } catch {
      return [];
    }
    try {
      const { size, ino } = fstatSync(fd);
      // Replaced or truncated since the last read: start over.
      if (ino !== this.inode || size < this.offset) this.offset = 0;
      this.inode = ino;
      if (size === this.offset) return [];
      const buffer = Buffer.alloc(size - this.offset);
      const read = readSync(fd, buffer, 0, buffer.length, this.offset);
      const end = buffer.lastIndexOf(10, read - 1) + 1; // leave a line still being written for next time
      this.offset += end;
      const out: T[] = [];
      for (const line of buffer.toString("utf8", 0, end).split("\n")) {
        if (!line.trim()) continue;
        try {
          out.push(JSON.parse(line) as T);
        } catch {
          /* skip corrupt line */
        }
      }
      return out;
    } finally {
      closeSync(fd);
    }
  }

  /** Replaces the whole file in one step, so a reader or a crash never sees half of it. */
  rewrite(records: object[]): void {
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, records.map((r) => `${JSON.stringify(r)}\n`).join(""), { mode: PRIVATE });
    renameSync(tmp, this.path);
  }
}
