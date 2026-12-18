/**
 * The inferred-location cache must return what was stored, region name included.
 *
 * A cache hit that kept `state_code` but dropped `state_name` left the landing
 * breadcrumb with a bare ISO 3166-2 code ("Japan > 27") on every visit after the
 * first, for as long as the cached inference stayed fresh.
 */

import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { LocationStorage } from '$lib/core/location/storage';
import { inferredLocationToGeoScope } from '$lib/core/location/template-filter';
import type { InferredLocation } from '$lib/core/location/types';

describe('LocationStorage inferred-location cache', () => {
	it('round-trips the region name with the region code', async () => {
		const storage = new LocationStorage();
		const inferred: InferredLocation = {
			country_code: 'JP',
			congressional_district: null,
			state_code: '27',
			state_name: 'Osaka',
			city_name: null,
			county_name: null,
			county_fips: null,
			confidence: 0.3,
			signals: [],
			inferred_at: new Date().toISOString()
		};

		await storage.storeInferredLocation(inferred);
		const cached = await storage.getInferredLocation();

		expect(cached?.state_code).toBe('27');
		expect(cached?.state_name).toBe('Osaka');

		const scope = cached && inferredLocationToGeoScope(cached);
		expect(scope).toMatchObject({ type: 'subnational', subdivisionName: 'Osaka' });
	});
});
