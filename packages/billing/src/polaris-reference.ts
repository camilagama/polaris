/**
 * The opaque reference Polaris still sends in the checkout's `externalReference`.
 * The provider does not carry it to the subscription (S1.3), so no fact depends on it.
 */
const polarisReferencePattern =
  /^pol_[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

function isPolarisReference(value: unknown): value is string {
  return typeof value === "string" && polarisReferencePattern.test(value);
}

export function newPolarisReference(uuid: string): string {
  const reference = `pol_${uuid.toLowerCase()}`;
  if (!isPolarisReference(reference)) {
    throw new TypeError("invalid_reference_uuid");
  }
  return reference;
}
