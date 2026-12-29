import { loadMupdfOnce } from "@/lib/jobs/shared-queue";
import type { PreviewAnswer, PreviewRequest } from "./preview-protocol";

interface Drawing {
  request: Extract<PreviewRequest, { type: "draw" }>;
  show: (picture: ImageBitmap | undefined) => void;
}

/** Draws the pages of one PDF, one at a time, for as long as its tool is open. */
export class PreviewSession {
  private worker: Worker | undefined;
  private closed = false;
  private waiting: Drawing[] = [];
  private current: Drawing | undefined;
  private lastId = 0;

  constructor(file: Blob, password?: string) {
    loadMupdfOnce()
      .then((mupdf) => {
        if (this.closed) return;
        this.worker = new Worker(new URL("../../workers/preview.worker.ts", import.meta.url), { type: "module", name: "preview" });
        this.worker.onmessage = ({ data }: MessageEvent<PreviewAnswer>) => {
          const drawing = this.current;
          this.current = undefined;
          if (drawing?.request.id === data.id) drawing.show(data.picture);
          this.next();
        };
        this.worker.onerror = () => this.fail();
        this.send({ type: "open", mupdf, file, password });
        this.next();
      })
      .catch(() => this.fail());
  }

  /** Returns a function that forgets the request, for a page that left the screen. */
  draw(page: number, width: number, height: number, show: Drawing["show"]): () => void {
    let wanted = true;
    const drawing: Drawing = {
      request: { type: "draw", id: ++this.lastId, page, width: Math.round(width), height: Math.round(height) },
      show: (picture) => (wanted ? show(picture) : picture?.close()),
    };
    this.waiting.push(drawing);
    this.next();
    return () => {
      wanted = false;
      this.waiting = this.waiting.filter((other) => other !== drawing);
    };
  }

  close() {
    this.closed = true;
    this.worker?.terminate();
    this.worker = undefined;
    this.waiting = [];
    this.current = undefined;
  }

  private send(request: PreviewRequest) {
    this.worker?.postMessage(request);
  }

  private next() {
    if (!this.worker || this.current) return;
    this.current = this.waiting.shift();
    if (this.current) this.send(this.current.request);
  }

  /** Pages can still be chosen by their number, so a tool goes on without pictures. */
  private fail() {
    const unanswered = [...(this.current ? [this.current] : []), ...this.waiting];
    this.close();
    unanswered.forEach(({ show }) => show(undefined));
  }
}
