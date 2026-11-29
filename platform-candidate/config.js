// Disabled by default. Supply both exact HTTPS origins only in the separately
// reviewed candidate deployment. Never enter real credentials in LAB.
// Example shape: {origin:'https://app.example.invalid',apiOrigin:'https://api.example.invalid'}
// For Firebase ID, add firebase:{projectId:'synthetic-project',apiKey:'PUBLIC_WEB_API_KEY'}.
// Both the Worker and the client must be configured for the same synthetic project.
export const candidateConfig = null;
