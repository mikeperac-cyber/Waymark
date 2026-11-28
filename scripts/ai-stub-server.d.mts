export interface StubMessage {
  role: string;
  content: string;
}

export interface StubRequest {
  path: string;
  model: string;
  stream: boolean;
  messages: StubMessage[];
}

export interface StubServer {
  origin: string;
  baseUrl: string;
  slowBaseUrl: string;
  port: number;
  requests: StubRequest[];
  reset(): void;
  lastRequest(): StubRequest | undefined;
  close(): Promise<void>;
}

export function startStubServer(options?: {
  chunkDelayMs?: number;
  slowChunkDelayMs?: number;
}): Promise<StubServer>;

export function stubAnswer(messages: StubMessage[]): string;
