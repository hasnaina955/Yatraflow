import type { PublicUser, User } from '../data/types'

export declare const BRAND_CREATOR_ID: string
export declare const CREATOR_HANDLE_RE: RegExp
export declare const RESERVED_CREATOR_HANDLES: Set<string>

export declare function normalizeCreatorHandle(raw: unknown): string | null
export declare function isValidCreatorHandle(raw: unknown): boolean
export declare function isReservedCreatorHandle(raw: unknown, creatorId?: string | null): boolean
export declare function validateCreatorHandleInput(
  raw: string,
  creatorId?: string | null,
): { ok: true; handle: string } | { ok: false; error: string }

export declare function creatorPath(
  userOrId: string | Pick<User | PublicUser, 'id'> & { profile?: { creatorHandle?: string | null } },
  explicitHandle?: string | null,
): `/${string}`

export declare function resolveCreatorByParam<
  T extends { id: string; profile?: { creatorHandle?: string | null } }
>(users: readonly T[], idOrHandle: string): T | undefined
