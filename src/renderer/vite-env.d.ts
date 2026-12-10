/// <reference types="vite/client" />

import type { DtekApi } from '../shared/types';

declare global {
  interface Window {
    dtekApi: DtekApi;
  }
}
