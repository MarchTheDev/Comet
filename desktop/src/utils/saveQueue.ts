export type SaveState = "saved" | "unsaved" | "saving" | "error";

type Snapshot = { path: string; content: string; revision: number };

/**
 * Debounce edits, serialize writes, and keep the latest failed edit for retry.
 * A note switch or window close can await flushAll() before proceeding.
 */
export class SaveQueue {
  private pending: Snapshot | null = null;
  /** Taken up for writing, not written yet. */
  private readonly writing = new Set<Snapshot>();
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly write: (path: string, content: string) => Promise<void>,
    private readonly onState: (state: SaveState) => void,
    private readonly onFailure: (error: unknown) => void,
    private readonly delay = 450,
  ) {}

  /** The file whose latest edit is not written yet, if there is one. */
  get unsaved(): string | null { return this.pending?.path ?? null; }

  queue(path: string, content: string) {
    // One edit waits at a time. An edit of another file is written now rather than
    // forgotten: a note and the edgeless around it are changed side by side.
    if (this.pending && this.pending.path !== path) void this.flush().catch(this.onFailure);
    this.pending = { path, content, revision: ++this.revision };
    this.onState("unsaved");
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch(this.onFailure);
    }, this.delay);
  }

  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const snapshot = this.pending;
    if (!snapshot) {
      const current = this.chain;
      try {
        await current;
      } catch (error) {
        // A newer edit/write can supersede a failed in-flight write.
        if (!this.pending && current === this.chain) throw error;
      }
      return;
    }

    this.pending = null;
    this.onState("saving");
    this.writing.add(snapshot);
    const operation = this.chain.catch(() => undefined).then(() => this.write(snapshot.path, snapshot.content)).finally(() => { this.writing.delete(snapshot); });
    this.chain = operation;
    try {
      await operation;
      if (!this.pending && this.chain === operation) this.onState("saved");
    } catch (error) {
      // Never restore an old snapshot over a newer edit or a queued write.
      if (snapshot.revision !== this.revision) {
        const newer = this.pending as Snapshot | null;
        if (newer && newer.path !== snapshot.path) throw error;
        return;
      }
      if (!this.pending) this.pending = snapshot;
      this.onState("error");
      throw error;
    }
  }

  /**
   * Rename the file being edited without stopping the person typing: the rename
   * takes its turn among the writes, and edits made meanwhile go to the new name.
   */
  async move(from: string, to: string, rename: () => Promise<void>): Promise<void> {
    await this.flushAll();
    const operation = this.chain.then(rename).then(() => {
      for (const snapshot of [...this.writing, this.pending]) if (snapshot?.path === from) snapshot.path = to;
    });
    // A rename that fails is the caller's to report; it must not look like a failed save.
    this.chain = operation.catch(() => undefined);
    await operation;
  }

  async flushAll(): Promise<void> {
    for (;;) {
      await this.flush();
      const current = this.chain;
      try {
        await current;
      } catch (error) {
        if (this.pending || current !== this.chain) continue;
        throw error;
      }
      if (!this.pending && current === this.chain) return;
    }
  }
}
