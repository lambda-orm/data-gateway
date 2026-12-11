package io.github.lambdaorm.gateway.jpa;

import jakarta.persistence.EntityTransaction;
import jakarta.persistence.RollbackException;

/**
 * A transaction of an EntityManager of the gateway: its writes go at the commit, in one script of λORM that the gateway
 * runs in one transaction of the source. A rollback writes nothing; after it, as after a commit that failed, nothing is
 * managed.
 */
final class GatewayTransaction implements EntityTransaction {
	private final GatewayEntityManager em;
	private boolean active;
	private boolean rollbackOnly;

	GatewayTransaction(GatewayEntityManager em) {
		this.em = em;
	}

	@Override
	public void begin() {
		if (active) throw new IllegalStateException("the transaction is already active");
		active = true;
		rollbackOnly = false;
	}

	@Override
	public void commit() {
		if (!active) throw new IllegalStateException("the transaction is not active");
		if (rollbackOnly) {
			rollback();
			throw new RollbackException("the transaction was marked for rollback");
		}
		try {
			em.write();
		} catch (RuntimeException e) {
			em.discard();
			throw new RollbackException("the commit failed, nothing was written: " + e.getMessage(), e);
		} finally {
			active = false;
		}
	}

	@Override
	public void rollback() {
		if (!active) throw new IllegalStateException("the transaction is not active");
		active = false;
		rollbackOnly = false;
		em.discard();
	}

	@Override
	public void setRollbackOnly() {
		if (!active) throw new IllegalStateException("the transaction is not active");
		rollbackOnly = true;
	}

	@Override
	public boolean getRollbackOnly() {
		if (!active) throw new IllegalStateException("the transaction is not active");
		return rollbackOnly;
	}

	@Override
	public boolean isActive() {
		return active;
	}
}
