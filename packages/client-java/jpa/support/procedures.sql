-- the procedures and functions the schema declares (support.sh); the tables come after, with the push
CREATE FUNCTION twice(n integer) RETURNS integer LANGUAGE sql AS 'SELECT n * 2';

CREATE PROCEDURE count_customers(IN p_city varchar, OUT p_total integer) LANGUAGE plpgsql AS $$
BEGIN
	SELECT count(*) INTO p_total FROM SUP_CUSTOMERS WHERE city = p_city;
END $$;

CREATE PROCEDURE customers_of(IN p_city varchar, OUT p_rows refcursor) LANGUAGE plpgsql AS $$
BEGIN
	OPEN p_rows FOR SELECT * FROM SUP_CUSTOMERS WHERE city = p_city;
END $$;
