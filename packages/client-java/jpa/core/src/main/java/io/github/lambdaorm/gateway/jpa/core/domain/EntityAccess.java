package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * What the credential of the connection may do with an entity, as the gateway says it ({@code /whoami}): its role
 * reads it, writes it, or both.
 *
 * @param read it may read it
 * @param write it may write it
 */
public record EntityAccess(boolean read, boolean write) {
}
