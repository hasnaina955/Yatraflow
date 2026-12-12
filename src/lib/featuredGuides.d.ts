export interface FeaturedGuide {
  readonly id: string
  readonly path: `/trip/${string}`
  readonly title: string
  readonly summary: string
  readonly calculator: string | null
}
export declare const FEATURED_GUIDES: readonly FeaturedGuide[]
export declare const CALCULATOR_SLUGS: Readonly<Record<'goa' | 'rajasthan' | 'meghalaya' | 'ladakh', string>>
export declare function guidesForCalculator(key: string): FeaturedGuide[]
export declare function featuredGuide(id: string): FeaturedGuide | null
export interface FeaturedCreator {
  readonly handle: string
  readonly path: `/creators/${string}`
  readonly label: string
}
export declare const FEATURED_CREATORS: readonly FeaturedCreator[]
export declare const BIKE_RENT_PATH: '/ladakh-bike-rent/'
export declare const BIKE_RENT_GUIDE_IDS: readonly string[]
