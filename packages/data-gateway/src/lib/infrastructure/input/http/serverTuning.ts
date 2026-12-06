import http from 'http'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { ClientAddress } from './clientAddress'

/** How long an idle connection stays open, and how long the headers of a request may take (server.keepAliveTimeout) */
export interface HttpServerTuning {
	keepAliveTimeoutMs: number
	headersTimeoutMs: number
}

/**
 * A server of a transport with the keep-alive of the configuration: longer than the one of the balancer in front
 * (60 s in most of them), so it is the balancer that closes an idle connection, never the gateway while the balancer
 * sends on it (PERFORMANCE.md PF12).
 */
export const tuned = <T extends http.Server>(server: T, tuning: HttpServerTuning | undefined): T => {
	if (tuning) {
		server.keepAliveTimeout = tuning.keepAliveTimeoutMs
		server.headersTimeout = tuning.headersTimeoutMs
	}
	return server
}

/**
 * The rate limit by the address of the client: behind trusted proxies (a balancer, an ingress), the one their
 * X-Forwarded-For says, not the proxy's (every client would share it).
 */
export const rateLimitByClient = (options: { windowMs: number, max: number }, trustedProxies: string[] = []): express.RequestHandler => {
	const address = new ClientAddress(trustedProxies)
	return rateLimit({
		windowMs: options.windowMs,
		max: options.max,
		standardHeaders: true,
		legacyHeaders: false,
		keyGenerator: (req) => address.of(req.socket.remoteAddress, req.headers['x-forwarded-for']) ?? 'unknown',
		validate: { xForwardedForHeader: false }
	})
}
