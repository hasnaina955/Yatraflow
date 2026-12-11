export declare const WORKSPACE_TAB_SEGMENTS: readonly string[]
export declare const PRIVATE_TRIP_ID_RE: RegExp
export declare const PUBLIC_GUIDE_ID_RE: RegExp
export declare const PUBLIC_GUIDE_ADDRESS_RE: RegExp

export declare function isPrivateTripId(value: unknown): value is string
export declare function isPublicGuideId(value: unknown): value is string
export declare function isPublicGuideAddress(value: unknown): value is string
export declare function extractGuideId(segment: unknown): string | null
export declare function slugifyGuideTitle(title: string | null | undefined, maxLen?: number): string
export declare function isValidStoredSlug(storedSlug: unknown): boolean
export declare function guideSlugSegment(pubId: string, title?: string | null, storedSlug?: string | null): string
export declare function guidePath(pubId: string, title?: string | null, storedSlug?: string | null): `/${string}`
export declare function workspacePath(tripId: string, tab?: string | null): `/${string}`
export declare function legacyTripRedirectPath(pathname: string, search?: string): string | null
export declare const GUIDE_KEYWORD_ADDRESSES: Readonly<Record<string, string>>
export declare const RETIRED_GUIDE_ADDRESSES: Readonly<Record<string, string>>
export declare function guideIdForKeywordAddress(segment: unknown): string | null
