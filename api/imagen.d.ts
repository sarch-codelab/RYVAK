/** Tipos públicos del proxy de imágenes de Vercel. */
export class UnsafeRemoteUrlError extends Error {}
export class RemoteBodyTooLargeError extends Error {}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface RemoteResponse {
  status: number;
  ok: boolean;
  url: string;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer?(): Promise<unknown>;
  discard(): void;
}

export interface RemoteFetchOptions {
  signal?: AbortSignal;
  maxBytes?: number;
  headers?: Record<string, string>;
}

export type RemoteFetch = (
  input: string | URL,
  options?: RemoteFetchOptions,
) => Promise<RemoteResponse>;

export function isPrivateIp(address: string): boolean;
export function isPrivateHost(host: string): boolean;
export function safeUrl(raw: string): URL | null;
export function resolvePublicHost(
  host: string,
  resolver?: (host: string, options: { all: true; verbatim: true }) => Promise<ResolvedAddress[]>,
): Promise<ResolvedAddress[]>;
export function fetchPublicUrl(
  input: string | URL,
  options?: RemoteFetchOptions,
): Promise<RemoteResponse>;
export function findPreviewImage(html: string, base: string): string | null;
export function findGifUrl(html: string, base: string): string | null;
export function pinimgGifCandidates(imageUrl: string): string[];
export function firstGifFrame(buffer: Buffer): Buffer | null;
export function stripExif(buffer: Buffer): Buffer;
export function createImageHandler(
  remoteFetch?: RemoteFetch,
): (req: unknown, res: unknown) => Promise<void>;

declare const handler: (req: unknown, res: unknown) => Promise<void>;
export default handler;
