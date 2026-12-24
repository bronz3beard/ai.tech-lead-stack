import { providerOf, vendorOf, type ModelOptions } from './model-registry';
import { TIER_POLICY, type Tier } from './tier-policy';

/**
 * With `anyVendor` a `vendor/model` id is its own vendor (`vendorOf`). Without
 * it such an id is unknown.
 */
export function validateDistinctModels(
  creator: string,
  auditor: string,
  tier: Tier,
  { anyVendor }: Pick<ModelOptions, 'anyVendor'> = {}
): void {
  if (TIER_POLICY[tier].isolation !== 'same-model' && creator === auditor) {
    throw new Error(
      `Orchestration Validation Failed: The Creator model (${creator}) and the Auditor model (${auditor}) must be distinct to ensure objective code review.`
    );
  }

  if (TIER_POLICY[tier].isolation === 'distinct-vendor') {
    const vendor = anyVendor ? vendorOf : providerOf;
    const creatorVendor = vendor(creator);
    const auditorVendor = vendor(auditor);
    if (creatorVendor === auditorVendor) {
      throw new Error(
        `Orchestration Validation Failed: The Creator model (${creator}, provider: ${creatorVendor}) and the Auditor model (${auditor}, provider: ${auditorVendor}) must be from distinct AI vendors under the ${tier} tier to ensure objective code review.`
      );
    }
  }
}
