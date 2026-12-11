package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;
import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.run;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import jakarta.persistence.EntityTransaction;

/**
 * A transaction of an EntityManager of the gateway: its writes go at the commit, in one script of λORM that the gateway
 * runs in one transaction of the source. A rollback writes nothing; after it, as after a commit that failed, nothing is
 * managed.
 */
final class GatewayTransaction implements EntityTransaction {
	private final Session session;

	GatewayTransaction(Session session) {
		this.session = session;
	}

	@Override
	public void begin() {
		run(session::begin);
	}

	@Override
	public void commit() {
		run(session::commit);
	}

	@Override
	public void rollback() {
		run(session::rollback);
	}

	@Override
	public void setRollbackOnly() {
		run(session::setRollbackOnly);
	}

	@Override
	public boolean getRollbackOnly() {
		return call(session::rollbackOnly);
	}

	@Override
	public boolean isActive() {
		return session.active();
	}

	/** @param timeout seconds the commit (its script) has in the gateway; null: its default */
	@Override
	public void setTimeout(Integer timeout) {
		session.timeout(timeout == null ? null : timeout * 1000);
	}

	@Override
	public Integer getTimeout() {
		Integer ms = session.timeout();
		return ms == null ? null : ms / 1000;
	}
}
