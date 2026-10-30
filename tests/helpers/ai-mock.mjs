// Deterministic stand-in for "@/lib/ai".
//
// The real module loads HuggingFace transformer pipelines (network + ~40MB
// model download on first use), which is unsuitable for unit tests. These
// spies return fixed, well-formed results matching the real contracts:
//
//   analyzeSentiment        -> { score, label }
//   maskBadWords            -> string (unchanged by default)
//   detectFakeReview        -> { isFake, fakeScore, confidence }
//   generateEmbedding       -> number[] | null
//   getAISearchSuggestions  -> string[]
//   suggestNegotiationPrice -> { minAcceptable, maxAcceptable, suggestedPrice }
//   predictOfferAcceptance  -> { acceptanceProbability, recommendation }
//   detectFraud             -> { isFlagged, riskScore, flags, recommendation }
//   predictDeliveryTime     -> { predictedDays, predictedDate, riskScore, ... }
//   generateRecommendations -> Array<{ productId, score, reason }>
//   forecastSales           -> { predicted, trend, confidence, factors }
//   predictChurn            -> { churnScore, riskLevel, factors, recommendation }
//   matchCategoryZeroShot   -> { matches, topMatch }
import { createSpy } from "./spies.mjs";

export const analyzeSentiment = createSpy(async () => ({
  score: 0.98,
  label: "POSITIVE",
}));

export const maskBadWords = createSpy(async (text) => text);

export const detectFakeReview = createSpy(async () => ({
  isFake: false,
  fakeScore: 0.02,
  confidence: 2,
}));

export const generateEmbedding = createSpy(async () => [0.1, 0.2, 0.3]);

export const getAISearchSuggestions = createSpy(async () => []);

export const suggestNegotiationPrice = createSpy(async (originalPrice = 0) => ({
  minAcceptable: originalPrice * 0.7,
  maxAcceptable: originalPrice * 0.95,
  suggestedPrice: originalPrice * 0.85,
}));

export const predictOfferAcceptance = createSpy(async () => ({
  acceptanceProbability: 0.75,
  recommendation: "LIKELY_ACCEPTED",
}));

export const detectFraud = createSpy(async () => ({
  isFlagged: false,
  riskScore: 0.05,
  flags: [],
  recommendation: "APPROVE",
}));

export const predictDeliveryTime = createSpy(async () => ({
  predictedDays: 3,
  predictedDate: new Date("2030-01-04T00:00:00.000Z").toISOString(),
  riskScore: 0.1,
  recommendation: "LOW_RISK",
}));

export const generateRecommendations = createSpy(async () => []);

export const forecastSales = createSpy(async () => ({
  predicted: 1000,
  trend: "STABLE",
  confidence: 0.7,
  factors: [],
}));

export const predictChurn = createSpy(async () => ({
  churnScore: 0.1,
  riskLevel: "LOW",
  factors: [],
  recommendation: "NO_ACTION",
}));

export const matchCategoryZeroShot = createSpy(async () => ({
  matches: [],
  topMatch: null,
}));

/** Reset all AI spies to their defaults. */
export const aiSpies = {
  analyzeSentiment,
  maskBadWords,
  detectFakeReview,
  generateEmbedding,
  getAISearchSuggestions,
  suggestNegotiationPrice,
  predictOfferAcceptance,
  detectFraud,
  predictDeliveryTime,
  generateRecommendations,
  forecastSales,
  predictChurn,
  matchCategoryZeroShot,
};

export function resetAIMock() {
  for (const spy of Object.values(aiSpies)) spy.mockReset();
}

export default aiSpies;
