# Deshi Bazar — AI-Powered E-Commerce Marketplace

<div align="center">

**A full-stack, AI-assisted e-commerce marketplace for Bangladesh** — semantic search, voice search, AI price negotiation, personalized recommendations, fraud detection, custom (bespoke) orders, churn prediction and business analytics for buyers, sellers and administrators.

</div>

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Key Features](#key-features)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Configure Environment Variables](#configure-environment-variables)
  - [Database Setup](#database-setup)
  - [Running the Application](#running-the-application)
- [Available Scripts](#available-scripts)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)
- [Database Schema](#database-schema)
- [API Reference](#api-reference)
- [Authentication & Authorization](#authentication--authorization)
- [Ordering & Pricing](#ordering--pricing)
- [AI Engine](#ai-engine)
- [Testing](#testing)
- [Architecture](#architecture)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

**Deshi Bazar** is a multi-vendor marketplace built on the **Next.js App Router**. It combines conventional commerce flows (catalogue, cart, checkout, orders, payments, reviews) with an AI layer implemented with **Hugging Face Transformers.js** that runs both server-side (Node) and client-side (WASM in the browser).

The platform serves three roles — **BUYER**, **SELLER** and **ADMIN** — with server-enforced permissions:

- **Buyers** browse, search, negotiate prices, place regular and custom orders, pay, and review products.
- **Sellers** manage their catalogue (regular + grocery), fulfil orders, respond to offers, and view analytics for their own products.
- **Admins** manage users, products, categories and recommendations, and access platform-wide analytics including sales forecasts and churn predictions.

### Highlights

| Area | What makes it notable |
| --- | --- |
| AI | 13 AI capabilities in a single module (`src/lib/ai.js`) plus in-browser Whisper voice search |
| Negotiation | Offer / counter-offer engine with AI-suggested price bounds and acceptance probability |
| Custom orders | Item-level "request → verify → price → confirm" workflow distinct from cart orders |
| Locations | Bangladesh administrative hierarchy (8 divisions → districts → postal codes) served from the backend |
| Testing | 32 API test files using Node's built-in test runner with ESM loader hooks and dependency doubles — no test framework dependency |

---

## Tech Stack

### Frontend

| Concern | Technology |
| --- | --- |
| Framework | Next.js **16.1.6** (App Router) |
| UI library | React **19.2.3** |
| Styling | Tailwind CSS **4** (via `@tailwindcss/postcss`) |
| State management | React Context API (`AuthContext`, `CartContext`, `ProductContext`) |
| HTTP client | Custom `fetch` wrapper (`src/services/api.js`) |
| Icons | `react-icons` |
| Charts | `recharts` |
| AI (browser) | `@huggingface/transformers` — Whisper voice search over WASM |

### Backend

| Concern | Technology |
| --- | --- |
| Runtime | Next.js API Routes (Node.js) |
| Database | PostgreSQL |
| ORM | Prisma **6.x** (`prisma-client-js` generator) |
| Authentication | JWT via `jose` (HS256) + `bcryptjs` password hashing |
| Email | `nodemailer` over Gmail SMTP (2FA codes, password resets) |
| File uploads | Custom route writing to `public/uploads/` |
| Request middleware | `src/middleware.js` (JWT verification + RBAC) |

### Tooling

| Concern | Technology |
| --- | --- |
| Package manager | npm |
| Migrations | Prisma Migrate |
| Tests | Node.js built-in test runner (`node --test`) with custom ESM loader |
| Path alias | `@/*` → `./src/*` (`jsconfig.json`) |

> **Note on versions:** `package.json` pins `@huggingface/transformers` to `latest`. The committed lockfile resolves it to **3.8.1**.


---

## Key Features

### AI Capabilities

All AI helpers live in **`src/lib/ai.js`** and are exported as async functions. Transformer pipelines are created lazily and memoised in a module-level cache (`getPipeline(task, model)`), so each model is loaded at most once per server process.

| Feature | Description | Function / Model |
| --- | --- | --- |
| Sentiment analysis | Scores the emotional tone of reviews and feedback | `analyzeSentiment()` — `sentiment-analysis` pipeline |
| Offensive-word masking | Masks strongly negative words with `*` (no hardcoded word list) | `maskBadWords()` — reuses the sentiment pipeline |
| Fake review detection | Flags very short, strongly negative reviews as spam | `detectFakeReview()` |
| Semantic search | Vector embeddings for intent-based product ranking | `generateEmbedding()` — `sentence-transformers/all-MiniLM-L6-v2` (fp32) |
| Search suggestions | Query autocomplete (helper exported; the live endpoint uses fast substring matching) | `getAISearchSuggestions()` |
| Price negotiation | Suggests acceptable price bounds for a product | `suggestNegotiationPrice()` |
| Offer acceptance | Predicts the probability an offer is accepted | `predictOfferAcceptance()` |
| Fraud detection | Risk-scores payments and flags suspicious transactions | `detectFraud()` |
| Delivery prediction | Estimates delivery date and risk score for an order | `predictDeliveryTime()` |
| Recommendations | Scores products from browsing/purchase history | `generateRecommendations()` |
| Sales forecasting | Moving-average forecast from historical sales | `forecastSales()` |
| Churn prediction | Scores churn probability and risk level per customer | `predictChurn()` |
| Zero-shot categorisation | Matches a product name to a category | `matchCategoryZeroShot()` — `Xenova/mobilebert-uncased-mnli` |

**In-browser voice search** (`src/app/search/page.js`) lazily loads `Xenova/whisper-base` (q8, WASM) via a cached transcriber. The ~40 MB model is downloaded from the Hugging Face Hub on first use, so an internet connection is required initially — nothing is uploaded to a speech service.

> **Graceful degradation:** every AI function is wrapped in `try/catch`. If a model cannot be loaded (offline, no cache), the function returns a safe default (e.g. `{ score: 0, label: "NEUTRAL" }`, `null` embedding) and the calling route falls back to a non-AI code path.

### Buyer Features

- Browse the catalogue and search with **semantic (embedding-based) search**, filters, sorting and pagination.
- **Voice search** in the browser using Whisper (no cloud speech API).
- Persistent **cart** and **wishlist**.
- **Price negotiation** — make offers and counter-offers on negotiable products.
- **Regular orders** from the cart and **custom orders** for bespoke item requests.
- **Payments** via bKash, Nagad or Cash on Delivery.
- Write reviews with AI sentiment scoring and fake-review flagging.
- Manage profile, saved addresses and payment details.
- Optional **two-factor authentication** and email-based password reset.

### Seller Features

- Create and manage **regular** and **grocery** products with image upload.
- Per-product `shippingCostPerUnit` applied per unit at checkout.
- Manage incoming orders (regular and custom) with view/edit modals.
- Respond to offers (`accept`, `reject`, `counter`).
- Confirm custom-order items (verify quantity, set price).
- Filter orders by division, district and free-text search.

### Admin Features

- **User management** — change role, verify, ban, delete; per-user detail view.
- **Product management** — list, create, update, bulk status update, delete.
- **Order management** — unified view of regular and custom orders.
- **Category management** — hierarchical categories with image upload.
- **Recommendation management** — generate and curate AI recommendations.
- **Analytics** — revenue, sales forecast, trending products, order-status breakdown.
- **Churn predictions** — risk levels and contributing factors per customer.

### Platform Features

- Bangladesh address hierarchy (division → district → postal code) for shipping and billing.
- Structured shipping and billing address fields on both order types.
- Distance-based shipping calculation for custom orders.
- Device session limiting (max 2 concurrent devices).
- Order-number generation for tracking.

---

## Getting Started

### Prerequisites

| Requirement | Version / Notes |
| --- | --- |
| Node.js | **18 or newer** (20+ recommended — the test runner glob support and several transitive deps target Node 20) |
| npm | Ships with Node.js |
| PostgreSQL | A reachable PostgreSQL instance (local or hosted) |
| Internet access | Required on first AI use, to download models from the Hugging Face Hub |

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd "ai-related/my-app"

# Install dependencies
npm install
```

> The app lives in the `my-app/` subdirectory. All commands below must be run from inside `my-app/`.

### Configure Environment Variables

Create a `.env` file in the `my-app/` directory. Next.js loads it natively.

```env
# ── Required ────────────────────────────────────────────────
DATABASE_URL="postgresql://user:password@localhost:5432/deshi_bazar?schema=public"
JWT_SECRET="replace-with-a-long-random-secret"

# ── Optional: token lifetime ────────────────────────────────
JWT_EXPIRES_IN="7d"

# ── Optional: email (2FA codes + password reset) ────────────
GMAIL_USER="you@gmail.com"
GMAIL_APP_PASSWORD="your-16-char-app-password"
GMAIL_FROM_NAME="Deshi Bazar"

# ── Optional: absolute base URL used to build reset links ───
NEXT_PUBLIC_API_URL="http://localhost:3000"
```

See [Environment Variables](#environment-variables) for the full reference.

> **Security:** `JWT_SECRET` has a hardcoded development fallback in `src/lib/auth.js`. Always set a real secret in production — the fallback is public knowledge and must never be relied upon.

### Database Setup

```bash
# Generate the Prisma client from the schema
npm run db:generate

# Apply migrations (creates/updates the schema)
npm run db:migrate

# …or push the schema without creating a migration (prototyping)
npm run db:push
```

The schema and its single init migration live in `prisma/`.

### Running the Application

```bash
# Development (hot reload)
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000).

```bash
# Production
npm run build
npm run start
```

---

## Available Scripts

| Script | Command | Description |
| --- | --- | --- |
| `dev` | `npm run dev` | Start the Next.js development server with hot reload |
| `build` | `npm run build` | Create an optimised production build |
| `start` | `npm run start` | Serve the production build |
| `test` | `npm test` | Run the API test suite with Node's built-in test runner |
| `test:watch` | `npm run test:watch` | Re-run the suite on file changes |
| `test:verbose` | `npm run test:verbose` | Run the suite with application logging enabled (debugging) |
| `test:coverage` | `npm run test:coverage` | Run the suite with experimental coverage reporting |
| `db:generate` | `npm run db:generate` | Generate the Prisma client from `prisma/schema.prisma` |
| `db:push` | `npm run db:push` | Push schema changes to the database without a migration |
| `db:migrate` | `npm run db:migrate` | Create and apply a development migration |

---

## Environment Variables

| Variable | Description | Example | Required |
| --- | --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string used by Prisma | `postgresql://user:pass@localhost:5432/deshi_bazar` | **Yes** |
| `JWT_SECRET` | Secret used to sign/verify JWT tokens (`HS256`) | `a-long-random-string` | **Yes** (dev fallback exists) |
| `JWT_EXPIRES_IN` | Access-token lifetime | `7d` | No — defaults to `7d` |
| `GMAIL_USER` | Gmail address used to send 2FA and reset emails | `you@gmail.com` | No — required for email features |
| `GMAIL_APP_PASSWORD` | Gmail **App Password** (not your account password) | `xxxxxxxxxxxxxxxx` | No — required for email features |
| `GMAIL_FROM_NAME` | Display name on outgoing mail | `Deshi Bazar` | No — defaults to `Deshi Bazar` |
| `NEXT_PUBLIC_API_URL` | Base URL for client `fetch` calls **and** for building password-reset links | `http://localhost:3000` | No — defaults to `http://localhost:3000` |
| `TEST_VERBOSE` | When set, restores `console.*` output during tests | `1` | No — test-only |

**Notes**

- If `GMAIL_USER` / `GMAIL_APP_PASSWORD` are unset, `src/lib/email.js` logs a warning at import time and email sending will fail. Everything else still works.
- The 2FA temporary-token lifetime (`5m`) is **not** configurable — it is a constant in `src/lib/auth.js`.
- `NEXT_PUBLIC_*` variables are inlined into the client bundle, so never put secrets in them.


---

## Project Structure

```
my-app/
├── prisma/
│   ├── schema.prisma                     # Data model (models + enums)
│   └── migrations/                       # Prisma migration history
├── public/                               # Static assets
│   └── uploads/                          # Uploaded product/category/avatar images
├── src/
│   ├── app/                              # Next.js App Router
│   │   ├── api/                          # Backend API routes (see API Reference)
│   │   │   ├── admin/                    # analytics, churn-predictions, orders, products, users
│   │   │   ├── auth/                     # login, register, forgot/reset-password, 2fa/
│   │   │   ├── cart/                     # cart + wishlist
│   │   │   ├── categories/               # categories + match/
│   │   │   ├── custom-orders/            # custom orders + [id]/ + [id]/confirm + [id]/items
│   │   │   ├── locations/                # Bangladesh divisions/districts/postal codes
│   │   │   ├── offers/                   # price negotiation
│   │   │   ├── orders/                   # orders + [id]/
│   │   │   ├── payments/                 # payment processing
│   │   │   ├── products/                 # catalogue + [id]/
│   │   │   ├── recommendations/          # AI recommendations
│   │   │   ├── reviews/                  # product reviews
│   │   │   ├── search/                   # semantic search + history/
│   │   │   ├── stats/                    # public platform statistics
│   │   │   ├── upload-image/             # multipart image upload
│   │   │   └── users/                    # users, users/[id], users/profile, users/2fa
│   │   ├── admin/                        # Admin dashboard
│   │   │   ├── analytics/full/           #   full analytics
│   │   │   ├── categories/               #   category management
│   │   │   ├── churn-predictions/        #   churn prediction table
│   │   │   ├── orders/                   #   order management
│   │   │   ├── products/                 #   product management + products/[id]
│   │   │   ├── recommendations/          #   recommendation management
│   │   │   └── users/                    #   user management
│   │   ├── seller/                       # Seller area
│   │   │   ├── custom-orders/[id]/       #   custom order detail
│   │   │   ├── orders/                   #   order management (tabs: orders / custom)
│   │   │   └── products/                 #   products, products/add, products/[id]/edit
│   │   ├── cart/                         # Cart + checkout shipping selection
│   │   ├── categories/                   # Category browsing
│   │   ├── checkout/                     # Checkout
│   │   ├── custom-order/                 # Create a custom order
│   │   ├── forgot-password/              # Request a reset link
│   │   ├── grocery/                      # Grocery catalogue
│   │   ├── login/                        # Login (+ 2FA step)
│   │   ├── offers/                       # Sent / received offers
│   │   ├── orders/                       # Order history + orders/[id]
│   │   ├── payments/                     # Payment history
│   │   ├── products/                     # Catalogue + products/[id]
│   │   ├── profile/                      # Profile, address, 2FA, avatar
│   │   ├── register/                     # Registration
│   │   ├── reset-password/               # Set a new password
│   │   ├── reviews/                      # Buyer / seller reviews
│   │   ├── search/                       # Search (filters + voice search)
│   │   ├── wishlist/                     # Saved items
│   │   ├── layout.js                     # Root layout
│   │   └── page.js                       # Home page
│   ├── components/
│   │   ├── common/                       # Button, Input, Card (+ CardHeader/Title/Content/Footer)
│   │   │   ├── AddressDisplay.js         # Shared structured-address renderer
│   │   │   └── index.js                  # Barrel exports
│   │   ├── layout/                       # Navbar, Footer
│   │   ├── product/                      # ProductCard
│   │   └── Providers.js                  # Composes Auth + Product + Cart providers
│   ├── context/
│   │   ├── AuthContext.js                # Auth state, login/register/logout, 2FA verify
│   │   ├── CartContext.js                # Cart + wishlist state
│   │   ├── ProductContext.js             # Catalogue state
│   │   └── index.js                      # Barrel exports
│   ├── lib/
│   │   ├── ai.js                         # All AI/ML helpers (Hugging Face)
│   │   ├── auth.js                       # JWT, bcrypt, 2FA + reset-token helpers
│   │   ├── bangladeshLocations.js        # Division → district → postal-code dataset
│   │   ├── email.js                      # Nodemailer transport + HTML email templates
│   │   └── prisma.js                     # Singleton PrismaClient
│   ├── services/
│   │   ├── api.js                        # fetch wrapper + token/user storage helpers
│   │   ├── adminService.js               # Admin operations
│   │   ├── authService.js                # Auth flows
│   │   ├── cartService.js                # Cart + wishlist
│   │   ├── locationService.js            # Location dropdown data
│   │   ├── orderService.js               # orderService + offerService
│   │   ├── paymentService.js             # Payments
│   │   ├── productService.js             # Catalogue
│   │   ├── recommendationService.js      # AI recommendations
│   │   ├── statsService.js               # Public stats
│   │   └── index.js                      # Barrel exports
│   └── middleware.js                     # JWT verification + RBAC for /api/*
├── tests/
│   ├── api/                              # 32 API route test files (*.test.mjs)
│   └── helpers/                          # register.mjs, loader.mjs, harness.mjs, doubles
├── jsconfig.json                         # "@/*" → "./src/*" path alias
├── next.config.js                        # Remote image patterns (gstatic, googleusercontent)
├── postcss.config.mjs                    # Tailwind CSS v4 PostCSS plugin
├── package.json                          # Dependencies and scripts
└── README.md                             # This file
```

### Layer Responsibilities

| Layer | Location | Responsibility |
| --- | --- | --- |
| Pages | `src/app/**/page.js` | Presentation + client-side routing and guards |
| Components | `src/components/` | Reusable presentational units |
| Context | `src/context/` | Cross-page client state (auth, cart, catalogue) |
| Services | `src/services/` | Client-side API access; keeps `fetch` details out of components |
| API routes | `src/app/api/**/route.js` | HTTP concerns, auth, validation, Prisma access |
| Libraries | `src/lib/` | Cross-cutting logic (auth, AI, email, locations, Prisma) |
| Middleware | `src/middleware.js` | Central JWT verification and admin gating for `/api/*` |

---

## Database Schema

The schema (`prisma/schema.prisma`) targets **PostgreSQL** and is normalised around 19 models.

### Enumerations

| Enum | Values |
| --- | --- |
| `Role` | `BUYER`, `SELLER`, `ADMIN` |
| `OfferStatus` | `PENDING`, `ACCEPTED`, `REJECTED`, `COUNTERED`, `EXPIRED`, `CANCELLED` |
| `OrderStatus` | `PENDING`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `RETURNED` |
| `PaymentStatus` | `PENDING`, `COMPLETED`, `FAILED`, `REFUNDED`, `FLAGGED` |
| `ProductType` | `REGULAR`, `GROCERY` |
| `ProductStatus` | `ACTIVE`, `INACTIVE`, `OUT_OF_STOCK`, `DELETED`, `EXPIRED` |
| `CustomOrderStatus` | `PENDING`, `VERIFIED`, `CONFIRMED`, `PROCESSING`, `OUT_FOR_DELIVERY`, `SHIPPED`, `DELIVERED`, `CANCELLED` |
| `CustomItemStatus` | `REQUESTED`, `AVAILABLE`, `UNAVAILABLE`, `ADJUSTED` |

### Models

| # | Model | Purpose | Notable fields |
| --- | --- | --- | --- |
| 1 | `User` | Accounts and access control | `role`, `isVerified`, `latitude`/`longitude`, `devices` (JSON, max 2), `twoFactor*`, `resetToken*` |
| 2 | `UserProfile` | Extended profile + behavioural analytics | `browsingHistory`, `purchaseHistory`, `interests`, `avgOrderValue`, `totalSpent`, `purchaseCount`, Bangladesh address fields |
| 3 | `Category` | Self-referential hierarchy | `parentId`, `isActive`, `image` |
| 4 | `Product` | Catalogue item | `productType`, `originalPrice`, `stock`, grocery fields (`unit`, `weight`, `expiryDate`, `isOrganic`, `freshness`), `isNegotiable`, `minAcceptablePrice`, `maxAcceptablePrice`, `shippingCostPerUnit`, `tags`, `embedding` |
| 5 | `ProductRecommendation` | AI suggestion rows | `score`, `reason`, recommended ↔ target product pair |
| 6 | `Offer` | Price negotiation | `initialOffer`, `counterOffer`, `finalPrice`, `aiSuggestedPrice`, `aiConfidence`, `expiresAt` |
| 7 | `Cart` | One cart per user | `totalPrice`, `discount`, `finalPrice` |
| 8 | `CartItem` | Cart line | `quantity`, `originalPrice`, `offerPrice`, `finalPrice` |
| 9 | `Order` | Regular order | `orderNumber`, `subtotal`, `discount`, `shippingCost`, `total`, structured ship/bill address, `shippingMethod`, `distance`, `predictedDeliveryDate`, `deliveryRiskScore` |
| 10 | `OrderItem` | Order line (price snapshot) | `quantity`, `price`, `offerDiscount`, `finalPrice` |
| 11 | `Payment` | Transaction | `method`, `status`, `fraudScore`, `isFlagged`, `flagReason`, `transactionId` (unique), links to `Order` **or** `CustomOrder` |
| 12 | `Review` | Product feedback | `rating` (1–5), `sentiment`, `sentimentScore`, `isFake`, `fakeScore`, `isVerified`, `helpfulCount`, `reportedCount` |
| 13 | `Wishlist` | Saved products | `@@unique([userId, productId])` |
| 14 | `SearchHistory` | Search behaviour | `query`, `filters`, `resultsCount`, `aiSuggestions` |
| 15 | `SalesAnalytics` | Daily business intelligence | `date`, `revenue`, `ordersCount`, `productsSold`, `categoryBreakdown`, `topProducts` |
| 16 | `TrendingProduct` | Popularity tracking | `trendScore`, `views`, `purchases`, `searchRank`, `period` |
| 17 | `ChurnPrediction` | Retention analytics | `userId` (unique), `churnScore`, `riskLevel`, `factors`, `predictedAt` |
| 18 | `CustomOrder` | Bespoke order | `orderNumber`, `status`, `shippingMethod`, `distance`, structured ship/bill address, links to buyer + seller |
| 19 | `CustomOrderItem` | Bespoke order line | `customItemName`, `requestedQuantity`, `unit`, `verifiedQuantity`, `verifiedPrice`, `itemTotal`, `status`, `sellerNotes` |

### Relationship Notes

- `User` 1—1 `UserProfile` (cascade delete) and 1—N `Product`, `Offer`, `Cart`, `Order`, `Payment`, `Review`, `SearchHistory`, `Wishlist`, `ProductRecommendation`.
- `CustomOrder` declares **two** `User` relations — `CustomOrdersAsBuyer` and `CustomOrdersAsSeller`.
- `Product` participates in two `ProductRecommendation` relations (`RecommendedProduct` and `RecommendedTo`).
- `Payment` optionally references either `Order` or `CustomOrder`.
- `Category.parentId` is self-referential, giving unlimited subcategory nesting.

---

## API Reference

All routes are Next.js Route Handlers under `src/app/api/`. Responses are JSON. Unless marked otherwise, authenticated endpoints expect:

```
Authorization: Bearer <jwt>
```

`Auth Required` values: **No** (public), **Yes** (any signed-in user), or a specific role. Roles marked `(optional)` mean a valid token is used when present but is not required.

### Authentication

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Register a new buyer or seller | No |
| `POST` | `/api/auth/login` | Authenticate; returns a JWT — or a pending-2FA token if 2FA is enabled | No |
| `POST` | `/api/auth/2fa/send` | Send a 6-digit 2FA code by email | No (pending-2FA token) |
| `POST` | `/api/auth/2fa/verify` | Verify the 2FA code and exchange it for a full access token | No (pending-2FA token) |
| `POST` | `/api/auth/forgot-password` | Email a password-reset link (1-hour expiry) | No |
| `POST` | `/api/auth/reset-password` | Set a new password using a reset token | No |

### Users

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/users` | List users; `?role=SELLER` filters to sellers | No (optional) |
| `GET` | `/api/users/[id]` | Get a single user | Yes |
| `GET` | `/api/users/profile` | Get the current user's profile | Yes |
| `PUT` | `/api/users/profile` | Update profile, address and avatar | Yes |
| `GET` | `/api/users/profile/recommendations` | Personalized recommendations for the current user | Yes |
| `POST` | `/api/users/2fa` | Enable 2FA (sends a verification code) | Yes |
| `POST` | `/api/users/2fa/verify` | Confirm the code and enable 2FA | Yes |
| `DELETE` | `/api/users/2fa` | Disable 2FA | Yes |

### Products

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/products` | List products with filters, sorting and pagination | No |
| `POST` | `/api/products` | Create a product (generates an AI embedding and price suggestions) | Seller |
| `GET` | `/api/products/[id]` | Get one product with category, seller and recent reviews | No |
| `PUT` | `/api/products/[id]` | Update a product (regenerates the embedding when name/description/tags change) | Seller (owner) |
| `DELETE` | `/api/products/[id]` | Delete a product | Seller (owner) |

**`GET /api/products` filters:** `categoryId`, `sellerId`, `minPrice`, `maxPrice`, `isNegotiable`, `productType` (`REGULAR`/`GROCERY`), `isOrganic`, `freshness`, `search`, `status`, `sortBy`, `sortOrder`, `page`, `limit`.

### Categories

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/categories` | List categories (top-level by default; `parentId`, `name`, `all` supported) | No |
| `POST` | `/api/categories` | Create a category | Admin |
| `PUT` | `/api/categories` | Update a category | Admin |
| `DELETE` | `/api/categories` | Delete a category (deactivated instead if it still has products) | Admin |
| `GET` | `/api/categories/match` | Zero-shot match a `productName` against active parent categories | No |

### Cart & Wishlist

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/cart?type=cart\|wishlist` | Get the cart (with suggested products) or the wishlist | Yes |
| `POST` | `/api/cart` | Add an item to the cart, or to the wishlist when `type=wishlist` | Yes |
| `PUT` | `/api/cart` | Update a cart item's quantity | Yes |
| `DELETE` | `/api/cart?itemId=X` or `?clearAll=true` | Remove one item, or clear the cart | Yes |

### Orders

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/orders` | List orders; `?type=buyer\|seller\|all` plus `status`, `division`, `district`, `search` | Yes |
| `POST` | `/api/orders` | Create an order from the cart (validates stock, computes shipping, predicts delivery) | **Buyer only** |
| `PUT` | `/api/orders` | Update status via `action`: `cancel`, `confirm`, `ship`, `deliver`, `return` | Role-dependent |
| `GET` | `/api/orders/[id]` | Get a single order | Yes |
| `PUT` | `/api/orders/[id]` | Update order details (address, notes, status) | Seller / Admin |
| `DELETE` | `/api/orders/[id]` | Delete an order | Admin |

**Status flow:** `PENDING → CONFIRMED → SHIPPED → DELIVERED → RETURNED / CANCELLED`

### Custom Orders

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/custom-orders` | List custom orders (`?type=buyer\|seller`, `status`, `division`, `district`, `search`) | Yes |
| `POST` | `/api/custom-orders` | Create a custom order with items (distance-based shipping) | **Buyer only** |
| `GET` | `/api/custom-orders/[id]` | Get one custom order with items | Yes |
| `PUT` | `/api/custom-orders/[id]` | Update status/details (`verify`, `confirm`, `process`, `ship`, `deliver`, `cancel`) | Seller / Admin |
| `POST` | `/api/custom-orders/[id]/confirm` | Seller confirms items and prices | Seller |
| `PATCH` | `/api/custom-orders/[id]/items` | Auto-price lookup for custom order items | Seller / Admin |
| `DELETE` | `/api/custom-orders/[id]` | Delete a custom order | Buyer / Admin |

**Status flow:** `PENDING → VERIFIED → CONFIRMED → PROCESSING → OUT_FOR_DELIVERY → DELIVERED / CANCELLED`

### Offers (Price Negotiation)

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/offers?type=sent\|received&status=X` | List offers sent or received by the current user | Yes |
| `POST` | `/api/offers` | Create an offer (attaches AI price suggestion and acceptance prediction) | Buyer |
| `PUT` | `/api/offers` | Respond with `action`: `accept`, `reject`, `counter`, `accept_counter` | Buyer / Seller |

### Payments

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/payments` | List payments (own for buyer/seller, all for admin); `search`, `status`, `page`, `limit` | Yes |
| `POST` | `/api/payments` | Process a payment (fraud-scored; updates the order status) | Buyer |
| `PUT` | `/api/payments` | Update a payment: `refund`, `approve` | Seller / Admin |
| `DELETE` | `/api/payments` | Delete a payment | Seller / Admin |

**Payment methods:** `bkash` (requires `transactionId` and `mobileNumber`), `nagad`, `cod`.

### Reviews

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/reviews?productId=X` | List reviews with aggregate stats. Without `productId`, scope follows the caller's role (admin: all, seller: own products, buyer: own) | No with `productId` |
| `POST` | `/api/reviews` | Create a review with AI sentiment analysis and fake detection | Buyer |
| `PUT` | `/api/reviews` | Update a review | Buyer |
| `DELETE` | `/api/reviews?reviewId=X` | Delete a review | Buyer / Admin |

> Negative reviews are returned with offensive words masked via `maskBadWords()`; flagged reviews are still shown and surfaced with a "Flagged as Fake" badge on the client.

### Search

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/search` | Product search. `q`, `categoryId`, `minPrice`, `maxPrice`, `isNegotiable`, `sortBy`, `page`, `limit`. Add `ai=true` for embedding-based semantic re-ranking | No (optional) |
| `GET` | `/api/search?suggestions=true&q=X` | Fast name-based autocomplete suggestions | No |
| `GET` | `/api/search/history` | Recent distinct queries for the current user | Yes |
| `DELETE` | `/api/search/history` | Clear the current user's search history | Yes |

### Recommendations

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/recommendations` | Get recommendations with filtering | No (optional) |
| `POST` | `/api/recommendations` | Generate AI recommendations for a user | Admin |
| `PUT` | `/api/recommendations` | Update a recommendation's score/reason | Admin |
| `DELETE` | `/api/recommendations` | Delete a recommendation | Admin |

### Locations & Stats

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/locations` | All divisions. `?division=X` → districts. `?division=X&district=Y` → postal codes | No |
| `GET` | `/api/stats` | Public platform stats (sellers, active products, satisfaction rate, orders) | No |
| `POST` | `/api/upload-image` | Upload an image (`multipart/form-data`, field `file`); `?folder=` selects the subfolder (default `categories`) | Yes |

### Admin

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `GET` | `/api/admin/users` | List users with churn predictions | Admin |
| `GET` | `/api/admin/users/[id]` | Single user detail | Admin |
| `PUT` | `/api/admin/users` | Update a user (role, verification, ban) | Admin |
| `DELETE` | `/api/admin/users` | Hard-delete a user | Admin |
| `GET` | `/api/admin/products` | List all products | Admin |
| `POST` | `/api/admin/products` | Create a product | Admin |
| `PUT` | `/api/admin/products` | Bulk update product status | Admin |
| `DELETE` | `/api/admin/products` | Delete products | Admin |
| `GET` | `/api/admin/products/[id]` | Single product | Admin |
| `PUT` | `/api/admin/products/[id]` | Update a product | Admin |
| `DELETE` | `/api/admin/products/[id]` | Delete a product | Admin |
| `GET` | `/api/admin/orders` | All regular + custom orders | Admin |
| `GET` | `/api/admin/analytics` | Revenue, sales forecast, trending products, top products | Admin |
| `GET` | `/api/admin/churn-predictions` | Churn predictions with filtering | Admin |

---

## Authentication & Authorization

### How authentication works

1. **Register / login** (`POST /api/auth/register`, `POST /api/auth/login`) returns a JWT signed with **HS256** (`jose`) containing `{ id, email, role }`.
2. The client stores the token in `localStorage` and attaches it as `Authorization: Bearer <token>` on every request (handled centrally by `src/services/api.js`).
3. Routes call `extractToken()` then `verifyToken()` from `src/lib/auth.js` and reject with `401` when the token is missing or invalid.
4. `src/middleware.js` also guards `/api/*` for a set of protected prefixes and, for `/api/admin/*`, requires `role === "ADMIN"`. On success it forwards `x-user-id`, `x-user-email` and `x-user-role` request headers.

**Middleware matcher:** `["/api/:path*"]`

**Protected prefixes** (`401` without a valid token): `/api/users/profile`, `/api/cart`, `/api/orders`, `/api/payments`, `/api/offers`, plus all of `/api/admin` (which additionally requires the `ADMIN` role, otherwise `403`).

### Two-factor authentication (2FA)

- Enabling 2FA (`POST /api/users/2fa` → `POST /api/users/2fa/verify`) sends a 6-digit code by email and stores it with a **5-minute** expiry.
- When a user with 2FA enabled logs in, `/api/auth/login` returns a **pending-2FA token** (5-minute lifetime, `pending2FA: true`) instead of an access token. The client then calls `/api/auth/2fa/send` and `/api/auth/2fa/verify` to obtain the full token.

### Password reset

`POST /api/auth/forgot-password` generates a 32-byte cryptographically random hex token (1-hour expiry) and emails a link to `${NEXT_PUBLIC_API_URL}/reset-password?token=...`. `POST /api/auth/reset-password` validates the token and stores a bcrypt hash of the new password.

### Password hashing

Passwords are hashed with **bcryptjs** (`genSalt(10)`), and verified with `bcrypt.compare`. Plaintext passwords are never persisted.

### Device limiting

`User.devices` is a JSON array of user-agent strings capped at **2** concurrent devices (`MAX_DEVICES = 2` in the login route).

### Role-Based Access Control (RBAC)

| Role | Capabilities |
| --- | --- |
| **BUYER** | Browse and search, manage cart/wishlist, place regular and custom orders, make offers, pay, write reviews, manage own profile |
| **SELLER** | Create and manage own products, fulfil orders for own products, respond to offers, confirm custom orders, view own analytics |
| **ADMIN** | Full platform management: users, products, categories, orders, recommendations, analytics, churn predictions |

**Permission matrix**

| Action | Buyer | Seller | Admin |
| --- | --- | --- | --- |
| View products / categories / stats | ✓ | ✓ | ✓ |
| Create products | ✗ | ✓ | ✓ |
| Edit products | ✗ | Own | Any |
| Delete products | ✗ | Own | Any |
| View orders | Own | Own / own products | All |
| Create orders (regular & custom) | ✓ | ✗ (`403`) | ✗ (`403`) |
| Cancel orders | Own | ✗ | Any |
| Confirm / ship orders | ✗ | Own products | Any |
| Deliver / return orders | Own | Own products | Any |
| View payments | Own | Own products | All |
| Process payments | ✓ | ✗ | Any |
| Refund payments | ✗ | Own products | Any |
| Create reviews | ✓ | ✗ | ✗ |
| Delete reviews | Own | Own | Any |
| Make offers | ✓ | ✗ | ✗ |
| Respond to offers | ✗ | Own products | Any |
| Manage categories | ✗ | ✗ | ✓ |
| Manage users | ✗ | ✗ | ✓ |
| Generate recommendations | ✗ | ✗ | ✓ |
| View churn predictions | ✗ | ✗ | ✓ |

> **Server-enforced:** buyers-only rules are enforced in the API, not just the UI. `POST /api/orders` and `POST /api/custom-orders` both return `403` unless `user.role === "BUYER"`, and `POST /api/products` returns `403` unless `user.role === "SELLER"`.

---

## Ordering & Pricing

### Who can place orders

Only **BUYER** accounts can place orders — both regular orders (from the cart) and custom orders. Sellers and admins are rejected server-side:

- `POST /api/orders` → `403` unless `user.role === "BUYER"`.
- `POST /api/custom-orders` → `403` unless `user.role === "BUYER"`.

### Regular order flow

1. Buyer adds items to the cart (`POST /api/cart`).
2. Buyer submits shipping details (`POST /api/orders`). The route validates the cart is non-empty, checks stock, computes shipping, and runs `predictDeliveryTime()`.
3. `PENDING → CONFIRMED → SHIPPED → DELIVERED`, with `CANCELLED` / `RETURNED` as terminal alternatives.
4. Payment is processed separately via `POST /api/payments`.

### Custom order flow

1. Buyer describes the items they want (`POST /api/custom-orders`), optionally with quantity and unit.
2. Seller verifies availability and sets prices, then confirms (`POST /api/custom-orders/[id]/confirm`).
3. `PENDING → VERIFIED → CONFIRMED → PROCESSING → OUT_FOR_DELIVERY → DELIVERED`, with `CANCELLED` as an alternative.

### Pricing rules

| Component | Rule |
| --- | --- |
| Subtotal | Σ (`price` × `quantity`) across items |
| Per-item shipping | Σ (`shippingCostPerUnit` × `quantity`); defaults to `0` (free) |
| Distance shipping | Custom orders only: `distance × ratePerKm`, based on the selected shipping method |
| Discount | Cart-level `discount` |
| Total | `subtotal + shippingCost − discount` |

> **Tax is not applied** anywhere in the codebase. Order totals are `subtotal + shipping − discount` (regular) and `subtotal + shipping` (custom).

### Address handling

Shipping and billing addresses are stored as **structured fields** on both `Order` and `CustomOrder`: `shipCountry`, `shipDivision`, `shipDistrict`, `shipPostalCode` (and the equivalent `billing*` fields). The client renders them via the shared `AddressDisplay` component, and the location dropdowns are populated from `GET /api/locations`.

---

## AI Engine

### Models used

| Task | Model / pipeline | Where it runs |
| --- | --- | --- |
| Sentiment analysis | default `sentiment-analysis` pipeline | Server (`src/lib/ai.js`) |
| Text embeddings | `sentence-transformers/all-MiniLM-L6-v2` (fp32, mean pooling, normalised) | Server (`src/lib/ai.js`) |
| Zero-shot classification | `Xenova/mobilebert-uncased-mnli` | Server (`src/lib/ai.js`) |
| Speech-to-text | `Xenova/whisper-base` (q8, WASM) | Browser (`src/app/search/page.js`) |

### Loading and caching

```js
// src/lib/ai.js — pipelines are created once and memoised by `${task}:${model}`
const pipelines = {};

async function getPipeline(task, model) {
  const key = `${task}:${model}`;
  if (!pipelines[key]) {
    const { pipeline: createPipeline } = await import("@huggingface/transformers");
    pipelines[key] = await createPipeline(task, model);
  }
  return pipelines[key];
}
```

The `@huggingface/transformers` package is imported **dynamically**, so it is not pulled into bundles that never touch AI code.

### Failure behaviour

Every exported AI function is wrapped in `try/catch` and returns a safe default on failure:

| Function | Fallback on error |
| --- | --- |
| `analyzeSentiment` | `{ score: 0, label: "NEUTRAL" }` |
| `detectFakeReview` | `{ isFake: false, fakeScore: 0, confidence: 0 }` |
| `generateEmbedding` | `null` → callers fall back to substring matching |
| `maskBadWords` | returns the original token unchanged |
| `matchCategoryZeroShot` | `{ matches: [] }` when input is empty |

### Notable implementation details

- **Semantic search** (`/api/search?ai=true`) ranks candidates by embedding similarity. If the embedding model is unavailable, the route degrades to a case-insensitive substring match.
- **Suggestions** (`?suggestions=true`) intentionally use fast substring matching rather than embeddings, for latency.
- **Fake review detection** flags a review only when it is strongly negative (`score > 0.99`) **and** shorter than 3 words — sentiment alone never marks a review fake, so legitimate negative reviews are not hidden.
- **Offensive-word masking** has no hardcoded word list: each token of a negative review is scored by the sentiment model and masked when `label === "NEGATIVE"` and `score >= 0.9`.
- **Price negotiation** returns acceptable bounds and an acceptance probability, stored on the `Offer` row as `aiSuggestedPrice` and `aiConfidence`.

### First-run cost

The first AI request downloads model weights from the Hugging Face Hub (tens of MB each; the browser Whisper model is ~40 MB). Subsequent calls reuse the cached pipeline within the process (server) or session (browser). For offline or air-gapped deployments, pre-populate the Hugging Face cache directory before starting the app.

---

## Testing

The project uses **Node's built-in test runner** — no Jest, Mocha or Vitest.

```bash
npm test                # run the full suite
npm run test:watch      # re-run on change
npm run test:coverage   # with coverage
npm run test:verbose    # keep console.* output (TEST_VERBOSE=1)
```

### How the suite works

Tests import Next.js route handlers **directly** as ES modules, using two loader hooks:

| File | Role |
| --- | --- |
| `tests/helpers/register.mjs` | Entry point (`--import`). Silences `console.*` unless `TEST_VERBOSE` is set, then registers the loader |
| `tests/helpers/loader.mjs` | Resolves the `@/*` alias to `src/`, forces `src/**/*.js` to parse as ESM, and swaps side-effecting modules for doubles |
| `tests/helpers/harness.mjs` | `loadRoute()`, `makeRequest()`, `makeNextRequest()`, `invoke()`, `callRoute()`, `paramsContext()`, `authToken()`, `pending2FAToken()`, `actors`, `assertRequiresAuth()`, `assertForbidden()`, `resetAll()` |

### Dependency doubles

| Real module | Double | Notes |
| --- | --- | --- |
| `@/lib/prisma` | `prisma-mock.mjs` | Proxy-based in-memory double; every model method is a spy |
| `@/lib/email` | `email-mock.mjs` | Records `send2FACode` / `sendResetPasswordEmail` calls |
| `@/lib/ai` | `ai-mock.mjs` | Fixed, contract-accurate AI results |
| `next/server` | `next-server-mock.mjs` | Minimal `NextResponse` / `NextRequest` |
| `fs/promises` | `fs-mock.mjs` | Keeps `/api/upload-image` off the real filesystem |

> `@/lib/auth` is deliberately **not** stubbed — real `jose` and `bcryptjs` are exercised so auth guards are tested faithfully. `authToken()` therefore issues genuinely signed JWTs.

### Test files

32 test files in `tests/api/`, one per route (or route group):

`admin-analytics`, `admin-churn`, `admin-orders`, `admin-product-item`, `admin-products`, `admin-user-item`, `admin-users`, `auth.2fa`, `auth.login`, `auth.password-reset`, `auth.register`, `cart`, `categories`, `categories-match`, `custom-orders`, `custom-orders-confirm`, `custom-orders-item`, `custom-orders-price`, `locations`, `offers`, `orders`, `payments`, `products`, `profile-recommendations`, `recommendations`, `reviews`, `search`, `search-history`, `stats`, `upload-image`, `users`, `users.2fa`.

A typical test asserts auth guards, role enforcement, happy paths, and the shapes passed to Prisma:

```js
const res = await callRoute(route.POST, {
  token: await authToken(actors.buyer),
  body,
});
assert.equal(res.status, 403);
```

> **Note:** the test glob in `package.json` is deliberately quoted (`"tests/**/*.test.mjs"`). Node 21+ treats the `--test` path argument as a glob, and an unquoted directory would be imported as a module and fail with `ERR_UNSUPPORTED_DIR_IMPORT`.

---

## Architecture

### Request data flow

```
React page / component
        │  (src/services/*.js)
        ▼
Service layer  ──►  src/services/api.js  (fetch + Bearer token)
        │
        ▼
Next.js API route  (src/app/api/**/route.js)
        │                    │
        │                    └──► src/lib/ai.js  (Hugging Face, optional)
        ▼
Prisma ORM  (src/lib/prisma.js)
        │
        ▼
PostgreSQL
```

### Layering

| Layer | Responsibility |
| --- | --- |
| Presentation | `src/app/**/page.js`, `src/components/**` — rendering and interaction only |
| Client state | `src/context/**` — auth, cart, catalogue |
| Client access | `src/services/**` — one module per domain, all built on `src/services/api.js` |
| HTTP | `src/app/api/**/route.js` — auth, validation, status codes, Prisma calls |
| Domain logic | `src/lib/**` — auth, AI, email, locations, Prisma client |
| Edge guard | `src/middleware.js` — JWT verification and admin gating for `/api/*` |

### Conventions

- **Path alias** — `@/*` maps to `./src/*` (`jsconfig.json`), used consistently in app and test code.
- **ESM everywhere** — application source is authored as ES modules; the test loader forces ESM parsing for `src/**/*.js`.
- **Barrel exports** — `src/services/index.js`, `src/context/index.js` and `src/components/common/index.js` re-export their public surface.
- **Provider composition** — `src/components/Providers.js` nests `AuthProvider → ProductProvider → CartProvider`, mounted once in the root layout.
- **Structured addresses** — both order models store explicit country/division/district/postal fields rather than a single string; `AddressDisplay` renders them consistently.
- **Centralised locations** — `src/lib/bangladeshLocations.js` is the single source of truth for the division/district/postal-code hierarchy, exposed through `GET /api/locations`.

### Security measures

- JWT (HS256) with configurable expiry; bcrypt password hashing (cost 10).
- RBAC enforced both in middleware and inside each route handler.
- Parameterised Prisma queries (no raw SQL string concatenation).
- `next.config.js` restricts remote images to `*.gstatic.com` and `*.googleusercontent.com`.
- Secrets are read from environment variables; `.env` is not committed.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `P1001: Can't reach database server` | Postgres not running / wrong `DATABASE_URL` | Start Postgres and verify the connection string |
| `@prisma/client did not initialize yet` | Prisma client not generated | Run `npm run db:generate` |
| API calls fail with `401` after login | Token missing from `localStorage`, expired, or `JWT_SECRET` changed | Sign in again; verify `JWT_SECRET` is stable |
| 2FA code never arrives | Gmail credentials missing or invalid | Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Gmail **App Password**) |
| AI features return neutral/empty results | Model download failed (offline or blocked) | Ensure internet access on first use, or pre-populate the HF cache |
| Voice search fails immediately | Whisper model not yet downloaded | Needs an internet connection the first time (~40 MB) |
| Search returns substring matches, not semantic results | Embedding model unavailable | Expected fallback; check server logs |
| `ERR_UNSUPPORTED_DIR_IMPORT` when running tests | Test glob was unquoted/expanded by the shell | Use the provided `npm test` script as-is |
| Uploaded images 404 | `public/uploads/` not writable | Ensure write permissions on that directory |

---

## Contributing

### Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feature/your-feature
   ```
2. Make your changes.
3. Run the test suite and the dev server:
   ```bash
   npm test
   npm run dev
   ```
4. Commit with a descriptive message and open a Pull Request.

### Standards

- Follow the existing code style (2-space indent, ES modules, `@/` imports, barrel exports).
- Add a `tests/api/*.test.mjs` file for any new API route; reuse `tests/helpers/harness.mjs`.
- Add JSDoc comments to exported library functions (`src/lib/**`).
- Update this README when you add routes, environment variables, scripts or models.
- Keep dependencies current and avoid introducing new frameworks where the existing stack suffices.

### Reporting issues

Include a clear description, reproduction steps, expected vs actual behaviour, logs or screenshots, and environment details (Node version, OS, browser).

---

## License

Released under the **MIT License**. See the `LICENSE` file for the full text.

---

## Acknowledgments

- [Hugging Face](https://huggingface.co/) — Transformers.js and the hosted models
- [Next.js](https://nextjs.org/) — React framework and App Router
- [Prisma](https://www.prisma.io/) — ORM and migrations
- [Tailwind CSS](https://tailwindcss.com/) — utility-first styling
- [Recharts](https://recharts.org/) — analytics visualisations
- All open-source maintainers whose work made this project possible

---

*Documentation reflects the current `my-app/` codebase. Package versions are those declared in `package.json` (`next@16.1.6`, `react@19.2.3`, `@prisma/client@^6.4.1`).*