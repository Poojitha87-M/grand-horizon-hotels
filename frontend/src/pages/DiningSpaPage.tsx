import { useEffect, useState } from "react";
import { api, ApiClientError } from "../lib/api";
import type { Facility, Restaurant } from "../types";
import { labelFromSlug } from "../lib/format";

export function DiningSpaPage() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.listRestaurants(), api.listFacilities()])
      .then(([r, f]) => {
        setRestaurants(r);
        setFacilities(f);
      })
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Could not load hotel details."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-[1360px] px-6 py-12 space-y-16">
      <section className="grid gap-8 lg:grid-cols-2 items-center">
        <div>
          <h1 className="font-serif text-[40px] leading-tight text-ink">Dining &amp; wellness</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary max-w-lg">
            Every restaurant schedule, dress code, spa policy, and facility hour below is served live
            from the Grand Horizon database — the same records Alex reads during voice calls.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="aspect-[4/3] overflow-hidden rounded-[12px] border border-hairline bg-cream-deep">
            <img
              src="/images/dining-room.jpg"
              alt="The Marlowe Dining Room at Grand Horizon"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="aspect-[4/3] overflow-hidden rounded-[12px] border border-hairline bg-cream-deep">
            <img
              src="/images/pool-terrace.jpg"
              alt="Cypress Infinity Pool and sandstone terrace"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-[8px] border border-[#842d24]/25 bg-[#f4e4e2] px-4 py-3 text-[13px] text-[#842d24]">
          {error}
        </div>
      ) : null}

      {/* Restaurants */}
      <section>
        <div className="border-b border-hairline pb-3">
          <h2 className="font-serif text-[30px] text-ink">Dining rooms &amp; lounges</h2>
        </div>

        {loading ? (
          <div className="mt-6 h-48 rounded-[12px] border border-hairline bg-cream-deep/50" />
        ) : (
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            {restaurants.map((venue) => (
              <article
                key={venue.id}
                className="rounded-[12px] border border-hairline bg-cream-soft p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[12px] text-ink-muted">{venue.cuisine}</p>
                    <h3 className="mt-0.5 font-serif text-[24px] text-ink">{venue.name}</h3>
                  </div>
                  <span className="font-mono text-[12px] text-forest shrink-0">
                    {venue.reservation_phone}
                  </span>
                </div>
                <p className="text-[14px] leading-relaxed text-ink-secondary">{venue.description}</p>
                <dl className="grid grid-cols-1 gap-2 border-y border-hairline py-3 text-[13px] sm:grid-cols-3">
                  <div>
                    <dt className="text-[11px] text-ink-muted">Breakfast</dt>
                    <dd className="text-ink mt-0.5">{venue.breakfast_hours}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Lunch</dt>
                    <dd className="text-ink mt-0.5">{venue.lunch_hours}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Dinner</dt>
                    <dd className="text-ink mt-0.5">{venue.dinner_hours}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
                  <span>{venue.location}</span>
                  <span>Dress: {venue.dress_code}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Facilities */}
      <section>
        <div className="border-b border-hairline pb-3">
          <h2 className="font-serif text-[30px] text-ink">Resort facilities &amp; services</h2>
        </div>

        <div className="mt-6 overflow-x-auto rounded-[12px] border border-hairline bg-cream-soft">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                <th className="px-5 py-3">Facility</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3">Hours</th>
                <th className="px-5 py-3">Location</th>
                <th className="px-5 py-3">Access policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-[13px]">
              {facilities.map((fac) => (
                <tr key={fac.id} className="align-top">
                  <td className="px-5 py-4">
                    <p className="font-medium text-ink">{fac.name}</p>
                    <p className="mt-0.5 text-[12px] text-ink-secondary max-w-sm">
                      {fac.description}
                    </p>
                  </td>
                  <td className="px-5 py-4 text-ink-secondary">{labelFromSlug(fac.category)}</td>
                  <td className="px-5 py-4 text-ink whitespace-nowrap">{fac.hours}</td>
                  <td className="px-5 py-4 text-ink-secondary">{fac.location}</td>
                  <td className="px-5 py-4 text-ink-secondary max-w-xs">
                    {fac.access_policy}
                    {fac.reservation_required ? (
                      <span className="mt-1 block text-[11px] font-medium text-brass-dark">
                        Advance booking recommended
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
