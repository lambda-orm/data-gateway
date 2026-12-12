package io.github.lambdaorm.gateway.jpa.spring;

import io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider;
import jakarta.persistence.EntityManagerFactory;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.AutoConfigurationPackages;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ResourceLoader;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.persistenceunit.PersistenceManagedTypesScanner;
import org.springframework.orm.jpa.support.OpenEntityManagerInViewInterceptor;
import org.springframework.transaction.TransactionManager;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * The auto-configuration of the provider of JPA on the λORM Data Gateway (S1 of the analysis): without Hibernate nor a
 * DataSource, the EntityManagerFactory of the entities of the packages of the application (those of
 * {@code @SpringBootApplication}), its JpaTransactionManager, the listeners of the entities created by Spring (the
 * AuditingEntityListener of Spring Data gets its dependencies), the ValidatorFactory of the application, and an
 * EntityManager for each web request (spring.lambdaorm.gateway.open-in-view). The repositories of Spring Data:
 * {@code @EnableJpaRepositories} in the application (the auto-configuration of Spring Boot needs a DataSource).
 */
// before the transactions of Spring Boot (its package in Boot 3 and in Boot 4): they take its transaction manager
@AutoConfiguration(beforeName = { "org.springframework.boot.autoconfigure.transaction.TransactionAutoConfiguration",
	"org.springframework.boot.transaction.autoconfigure.TransactionAutoConfiguration" })
@ConditionalOnClass(GatewayPersistenceProvider.class)
@ConditionalOnProperty(prefix = "spring.lambdaorm.gateway", name = "url")
@EnableConfigurationProperties(GatewayJpaProperties.class)
public class GatewayJpaAutoConfiguration {
	/**
	 * @param properties the properties of the provider
	 * @param beanFactory the bean factory (the packages of the application; the listeners)
	 * @param resourceLoader the resource loader (the scan of the entities)
	 * @param validators the ValidatorFactory of the application, when it has one
	 * @return the EntityManagerFactory
	 */
	@Bean
	@ConditionalOnMissingBean({ LocalContainerEntityManagerFactoryBean.class, EntityManagerFactory.class })
	public LocalContainerEntityManagerFactoryBean entityManagerFactory(GatewayJpaProperties properties, ConfigurableListableBeanFactory beanFactory,
		ResourceLoader resourceLoader, ObjectProvider<Object> validators) {
		List<String> packages = AutoConfigurationPackages.has(beanFactory) ? AutoConfigurationPackages.get(beanFactory) : new ArrayList<>();
		LocalContainerEntityManagerFactoryBean factory = new LocalContainerEntityManagerFactoryBean();
		factory.setPersistenceUnitName("default");
		factory.setJpaVendorAdapter(new GatewayJpaVendorAdapter());
		factory.setManagedTypes(new PersistenceManagedTypesScanner(resourceLoader).scan(packages.toArray(new String[0])));
		Map<String, Object> map = new LinkedHashMap<>(properties.getProperties());
		map.put("lambdaorm.gateway.url", properties.getUrl());
		if (properties.getApiKey() != null) map.put("lambdaorm.gateway.apiKey", properties.getApiKey());
		if (properties.getToken() != null) map.put("lambdaorm.gateway.token", properties.getToken());
		if (properties.getStage() != null) map.put("lambdaorm.gateway.stage", properties.getStage());
		if (properties.getView() != null) map.put("lambdaorm.gateway.view", properties.getView());
		if (properties.getBatchSize() != null) map.put("lambdaorm.gateway.batchSize", properties.getBatchSize());
		map.put("lambdaorm.gateway.logValues", properties.isLogValues());
		// the listeners of the entities (@EntityListeners): the bean of its class (the AuditingEntityListener of
		// @EnableJpaAuditing), or one created by Spring, with its dependencies
		Function<Class<?>, Object> listeners = type -> {
			Object bean = beanFactory.getBeanProvider(type).getIfUnique();
			return bean != null ? bean : beanFactory.createBean(type);
		};
		map.put("lambdaorm.gateway.listeners", listeners);
		Object validatorFactory = validatorFactory(beanFactory);
		if (validatorFactory != null) map.put("jakarta.persistence.validation.factory", validatorFactory);
		factory.setJpaPropertyMap(map);
		return factory;
	}

	/** The ValidatorFactory of the application, when jakarta.validation is there and it has one */
	private static Object validatorFactory(ConfigurableListableBeanFactory beanFactory) {
		try {
			Class<?> type = Class.forName("jakarta.validation.ValidatorFactory", false, GatewayJpaAutoConfiguration.class.getClassLoader());
			return beanFactory.getBeanProvider(type).getIfAvailable();
		} catch (ClassNotFoundException | LinkageError e) {
			return null;
		}
	}

	/**
	 * @param entityManagerFactory the EntityManagerFactory
	 * @return the JpaTransactionManager (a transaction is the script of the commit)
	 */
	@Bean
	@ConditionalOnMissingBean(TransactionManager.class)
	public JpaTransactionManager transactionManager(EntityManagerFactory entityManagerFactory) {
		return new JpaTransactionManager(entityManagerFactory);
	}

	/** An EntityManager for each web request: lazy collections read while the response is written */
	@Configuration(proxyBeanMethods = false)
	@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
	@ConditionalOnClass(WebMvcConfigurer.class)
	@ConditionalOnProperty(prefix = "spring.lambdaorm.gateway", name = "open-in-view", havingValue = "true", matchIfMissing = true)
	static class OpenInView {
		/**
		 * @param entityManagerFactory the EntityManagerFactory
		 * @return the interceptor of the web requests
		 */
		@Bean
		@ConditionalOnMissingBean(OpenEntityManagerInViewInterceptor.class)
		OpenEntityManagerInViewInterceptor openEntityManagerInViewInterceptor(EntityManagerFactory entityManagerFactory) {
			OpenEntityManagerInViewInterceptor interceptor = new OpenEntityManagerInViewInterceptor();
			interceptor.setEntityManagerFactory(entityManagerFactory);
			return interceptor;
		}

		/**
		 * @param interceptor the interceptor
		 * @return the configuration of Spring MVC that registers it
		 */
		@Bean
		WebMvcConfigurer openEntityManagerInViewConfigurer(OpenEntityManagerInViewInterceptor interceptor) {
			return new WebMvcConfigurer() {
				@Override
				public void addInterceptors(InterceptorRegistry registry) {
					registry.addWebRequestInterceptor(interceptor);
				}
			};
		}
	}
}
