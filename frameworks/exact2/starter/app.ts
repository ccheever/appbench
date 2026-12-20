import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

const sources: Sources = {
  loadGreeting: async (): Promise<Result<'loadGreeting'>> => ({ text: 'AppBench Exact2 Starter' }),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
