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
