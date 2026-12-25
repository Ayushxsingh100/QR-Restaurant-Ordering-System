# Product requirements and roadmap

DineFlow QR is an independent commercial multi-tenant restaurant operations product. A customer can eventually discover a table from a QR, join an active guest session, browse an available menu, submit an operational order and request service. Restaurant staff administer permitted branches, prepare kitchen items and respond to requests. The founder controls tenant provisioning, entitlements, theme releases and audited support access.

| Surface                   | Intended workflow                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| Customer                  | Mobile-first QR entry, menu, modifiers, cart, order status and service requests                      |
| Restaurant administration | Branch settings, staff, permitted menu edits, table/session administration and operational metrics   |
| Kitchen display           | Tablet and desktop queues, stations, item progression and retry-aware synchronization                |
| Founder administration    | MFA, provisioning, entitlements, theme governance, health and support grants                         |
| Cloud API                 | REST/OpenAPI, server-side validation, role checks, tenant context, auditable writes and integrations |
| Optional edge service     | Future branch-specific local continuity on existing hardware, with SQLite and safe reconciliation    |

Standalone operation requires no SmartDukaan account. Mode determines price, table and finance authorities. Connected capability gaps must be visible and must fail closed. Guests use temporary, revocable session credentials. Printed QR codes stay stable between meals. Founder-controlled themes support compiled alternative interfaces, versions, permission-scoped customization and emergency recovery.

Operational availability has a 99.9% design target measured per covered service. Commercial offers must reflect measured capacity and availability. INR 0 is the mandatory development expenditure and recurring infrastructure target. Provider choices, usage and commercial-use terms must be revalidated before sales or deployment.

## Roadmap

1. **Phase 0** establishes architecture, engineering tooling, schemas, contracts, state graphs and visual integration boundaries.
2. **Phase 1 candidate** covers authenticated tenant/branch provisioning and standalone QR-to-order through verified menu pricing. It requires a separate directive and authorization to begin.
3. **Later phases** cover kitchen and waiter workflow, operational analytics, founder theme publishing and entitlements, and qualified connected and offline capabilities. Scope and acceptance are set per phase.
