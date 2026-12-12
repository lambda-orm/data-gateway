package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.jpa.adapter.GatewayQuery;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import jakarta.persistence.CacheRetrieveMode;
import jakarta.persistence.CacheStoreMode;
import jakarta.persistence.TypedQuery;

/**
 * A query of JPQL of Jakarta Persistence 3.2: the one of 3.1, and getSingleResultOrNull, the modes of the cache (there
 * is no second level cache: they are kept) and the timeout (a hint).
 *
 * @param <X> the class of its results
 */
final class GatewayQuery32<X> extends GatewayQuery<X> {
	private CacheRetrieveMode retrieve = CacheRetrieveMode.USE;
	private CacheStoreMode store = CacheStoreMode.USE;
	private Integer timeout;

	GatewayQuery32(Session session, String text, Class<X> resultClass) {
		super(session, text, resultClass);
	}

	GatewayQuery32(Session session, String text, Class<X> resultClass, boolean lambda) {
		super(session, text, resultClass, lambda);
	}

	@Override
	public X getSingleResultOrNull() {
		open();
		return singleResultOrNull();
	}

	@Override
	public TypedQuery<X> setCacheRetrieveMode(CacheRetrieveMode cacheRetrieveMode) {
		open();
		this.retrieve = cacheRetrieveMode;
		return this;
	}

	@Override
	public TypedQuery<X> setCacheStoreMode(CacheStoreMode cacheStoreMode) {
		open();
		this.store = cacheStoreMode;
		return this;
	}

	@Override
	public CacheRetrieveMode getCacheRetrieveMode() {
		open();
		return retrieve;
	}

	@Override
	public CacheStoreMode getCacheStoreMode() {
		open();
		return store;
	}

	@Override
	public TypedQuery<X> setTimeout(Integer timeout) {
		open();
		this.timeout = timeout;
		return this;
	}

	@Override
	public Integer getTimeout() {
		open();
		return timeout;
	}
}
