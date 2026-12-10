/** Doorbell connection details the API hands to clients (never includes the service key). */
export interface RealtimeInfo {
  url: string;
  anonKey: string;
  topic: string;
}
