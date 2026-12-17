# WhatsApp module (planned)

Status: **design only, not built.** This describes what the module will do so scope, pricing and approvals can be agreed with a client before any code is written.

## Goal
Send automatic WhatsApp messages from order, payment and shipment events that the dashboard already collects. Replies and campaigns are later phases.

## Phases

| Phase | Scope | Notes |
|---|---|---|
| 1. Sending | Automated transactional messages (events below), COD confirmation, delivery log, wallet balance | Smallest useful version |
| 2. Recovery | Abandoned-cart and RTO-recovery reminders (marketing messages) | Needs opt-in tracking and a send cap per customer |
| 3. Inbox | Customer replies in a team inbox, assignment, quick replies | Largest piece. A hosted provider inbox is the alternative to building it |
| 4. Broadcasts | Campaigns to opted-in segments, with delivery and read reports | Marketing rate applies to every message |

## Message events (phase 1 and 2)

| # | Event | Trigger source | Category | Message idea |
|---|---|---|---|---|
| 1 | Order placed | Shopify `orders/create` | Utility | "Hi {{name}}, we got your order {{order_no}} for {{total}}." |
| 2 | COD confirmation request | Shopify order with COD | Utility | "Please confirm your COD order {{order_no}}. Reply YES or NO." (quick-reply buttons) |
| 3 | Payment received | Razorpay `payment.captured` | Utility | "Payment of {{amount}} received for {{order_no}}." |
| 4 | Payment failed | Razorpay `payment.failed` | Utility | "Your payment for {{order_no}} did not go through. Retry here: {{link}}" |
| 5 | Shipped | Shiprocket tracking: picked up or in transit | Utility | "Your order is on the way. Track: {{tracking_link}}" |
| 6 | Out for delivery | Shiprocket tracking | Utility | "Your order arrives today." |
| 7 | Delivery failed (NDR) | Shiprocket NDR status | Utility | "Delivery attempt failed. Reply to reschedule or update your address." |
| 8 | Delivered | Shiprocket tracking: delivered | Utility | "Delivered! Thank you for shopping with us." |
| 9 | Abandoned cart | Shopify checkout not completed after a delay | **Marketing** | "You left items in your cart. Complete your order: {{link}}" |
| 10 | RTO prevention | Shiprocket RTO initiated | Utility or marketing, depending on wording | "Your order is being returned. Reply if you want it re-sent." |

Meta decides the final category when it reviews a template, so a template written like a promotion is billed at the marketing rate.

## How it works

```
event (webhook) ──► rules per tenant ──► message queue ──► WhatsApp Cloud API ──► customer
                         │                    │                    │
                  opt-in + dedupe        retries, rate       delivery webhooks
                  + wallet check          limits             (sent, delivered, read, failed)
                                                                     │
                                                              message_log table
```

1. **Event in:** the existing Shopify, Razorpay and Shiprocket handlers emit an internal event such as `order.shipped`.
2. **Rules:** each tenant has switches per event (on/off), an optional delay, and the template to use.
3. **Checks before sending:** the customer has opted in, the same message was not already sent for this order, the tenant's wallet covers the cost, and quiet hours are respected for marketing messages.
4. **Send:** a queue calls the WhatsApp Cloud API with the approved template and the order variables.
5. **Status back:** Meta sends delivery webhooks, stored in the message log and shown on the dashboard.

## Planned data model (tenant-scoped, like every table)

- `wa_accounts`: tenant, WhatsApp business account id, phone number id, encrypted access token, quality rating, status
- `wa_templates`: tenant, name, category, language, body, approval status (draft, pending, approved, rejected)
- `wa_rules`: tenant, event, template, enabled, delay_minutes
- `wa_optins`: tenant, phone, source (checkout, COD confirmation, manual import), opted_in_at, opted_out_at
- `wa_messages`: tenant, order_id, event, template, phone, status (queued, sent, delivered, read, failed), error, cost, timestamps. Unique on (tenant, order_id, event) to stop duplicates
- `wa_wallet`: tenant, balance, and a ledger of top-ups and per-message debits

## Compliance and operating rules

- The WhatsApp Business account, phone number and business verification belong to **the client**, using his own business documents. The platform operator only has delegated access.
- Send marketing messages only to customers who opted in. Honour STOP and opt-out replies immediately.
- Every template must be approved by Meta before use. Track approval status and block sending of unapproved templates.
- Watch the number's quality rating. Pause marketing sends automatically if it drops.
- Meta bills per delivered message. Rates and categories change, so read them from configuration, not hard-coded values.

## Cost model

- Platform cost: Meta's per-message charge only, passed through at cost via a prepaid wallet. Utility and marketing are priced differently.
- Block sending when the wallet cannot cover the message, and alert the client and operator before it runs out.
- Phase 3 (inbox): decide between building it and using a provider's inbox before quoting.

## Out of scope for phase 1
Inbox, chatbots, broadcasts, product catalogue and in-chat checkout, multi-language templates.

## Acceptance criteria for phase 1
- Events 1 to 8 send the correct approved template with the right order data, once per order per event.
- A customer without opt-in gets no marketing message. A message is never sent twice for the same order and event.
- Delivery status appears in the dashboard within a minute of Meta reporting it.
- The wallet balance is shown, debited per message, and sending stops with an alert at zero.
- Tests cover rule evaluation, duplicate protection, opt-in checks and wallet handling, using a fake Cloud API.
