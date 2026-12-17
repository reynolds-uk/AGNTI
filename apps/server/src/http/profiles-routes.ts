import { loadProfiles } from "../jobs/profiles.ts";

type Response = { status: number; body: object };

export function workersBody(dir: string | null): Response {
  if (dir === null) {
    return { status: 200, body: { set: false, profiles: [], errors: [] } };
  }
  return { status: 200, body: { set: true, ...loadProfiles(dir) } };
}
