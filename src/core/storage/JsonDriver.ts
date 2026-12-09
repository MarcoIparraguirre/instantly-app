import fs from 'fs';
import path from 'path';

export interface IJsonStorageDriver {
  read<T>(filename: string, defaultValue: T): T;
  readStrict?<T>(filename: string, defaultValue: T): T;
  write<T>(filename: string, data: T): void;
}

export class JsonStorageDriver implements IJsonStorageDriver {
  private baseDir: string;

  constructor(baseDir: string = path.join(process.cwd(), 'data')) {
    this.baseDir = baseDir;
    this.ensureDirectoryExists();
  }

  private ensureDirectoryExists(): void {
    if (!fs.existsSync(this.baseDir)) {
      try {
        fs.mkdirSync(this.baseDir, { recursive: true });
      } catch (err) {
        console.error(`Failed to create data directory at ${this.baseDir}:`, err);
      }
    }
  }

  private resolvePath(filename: string): string {
    return path.join(this.baseDir, filename);
  }

  read<T>(filename: string, defaultValue: T): T {
    const fullPath = this.resolvePath(filename);
    try {
      if (!fs.existsSync(fullPath)) {
        this.write(filename, defaultValue);
        return defaultValue;
      }
      const raw = fs.readFileSync(fullPath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch (err) {
      throw new Error(`Cannot read ${filename}`, { cause: err });
    }
  }

  /**
   * Fail-closed read for safety-critical files such as blocklists:
   * initializes missing files, but throws on I/O or JSON parse errors.
   */
  readStrict<T>(filename: string, defaultValue: T): T {
    const fullPath = this.resolvePath(filename);
    if (!fs.existsSync(fullPath)) {
      this.write(filename, defaultValue);
      return defaultValue;
    }
    const raw = fs.readFileSync(fullPath, 'utf-8');
    return JSON.parse(raw) as T;
  }

  write<T>(filename: string, data: T): void {
    const fullPath = this.resolvePath(filename);
    try {
      const temporary = fullPath + '.' + crypto.randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
        fs.renameSync(temporary, fullPath);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
    } catch (err) {
      throw new Error(`Cannot persist ${filename}`, { cause: err });
    }
  }
}
