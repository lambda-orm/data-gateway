package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.jpa.adapter.GatewayStoredProcedureQuery;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import jakarta.persistence.CacheRetrieveMode;
import jakarta.persistence.CacheStoreMode;
import jakarta.persistence.StoredProcedureQuery;
import java.util.List;

/**
 * A call of Jakarta Persistence 3.2: the one of 3.1, and getSingleResultOrNull, the modes of the cache (there is no
 * second level cache: they are kept) and the timeout (a hint).
 */
final class GatewayStoredProcedureQuery32 extends GatewayStoredProcedureQuery {
	private CacheRetrieveMode retrieve = CacheRetrieveMode.USE;
	private CacheStoreMode store = CacheStoreMode.USE;
	private Integer timeout;

	GatewayStoredProcedureQuery32(Session session, String procedure, Class<?> resultClass) {
		super(session, procedure, resultClass);
	}

	@Override
	public Object getSingleResultOrNull() {
		List<?> list = getResultList();
		if (list.isEmpty()) return null;
		if (list.size() > 1) throw new jakarta.persistence.NonUniqueResultException(procedure() + " answered " + list.size() + " rows");
		return list.get(0);
	}

	@Override
	public StoredProcedureQuery setCacheRetrieveMode(CacheRetrieveMode cacheRetrieveMode) {
		this.retrieve = cacheRetrieveMode;
		return this;
	}

	@Override
	public StoredProcedureQuery setCacheStoreMode(CacheStoreMode cacheStoreMode) {
		this.store = cacheStoreMode;
		return this;
	}

	@Override
	public CacheRetrieveMode getCacheRetrieveMode() {
		return retrieve;
	}

	@Override
	public CacheStoreMode getCacheStoreMode() {
		return store;
	}

	@Override
	public StoredProcedureQuery setTimeout(Integer timeout) {
		this.timeout = timeout;
		return this;
	}

	@Override
	public Integer getTimeout() {
		return timeout;
	}
}
