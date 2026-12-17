# Pull

This page explains pull, which updates the schema file with the structure of the sources (databases) of a stage: what it keeps, and how to run it with `dgw pull`, from the IDE or from an application.
Use it to start a schema from a database that already exists, or to bring into the schema the changes someone made in the database.

## What pull keeps

Pull reads the tables and columns of the databases and merges them into the schema: new tables become entities, new columns become properties, and the mappings are updated. Pull does not change the databases.
By default it also removes from the schema the entities, properties and relations that are no longer in the database,
also with a sparse mapping (an entity or property without its own entry, named as its table or column).
`dgw pull --keep` removes nothing (the three removals go together through the gateway).
It can be run on an existing schema: what was written by hand is kept, for example

- relation names chosen by hand and `weak` relations between sources (which have no foreign key in the database),
- `application` (its projects and their files),
- `infrastructure.stages`.

Columns named with reserved words (for example `order`) are supported.

What pull writes:

- The primary key and the unique key are the database's, with their columns in its order. The unique key is λORM's
  `<table>_UK`, or else the only unique constraint; every other unique constraint or unique index becomes an index with
  `unique: true`.
- A relation is named after the columns of its foreign key without their id suffix (`customer_id`, `CustomerID` →
  `customer`), or after the entity it references, in singular (`Customers` → `customer`), and never with the name of
  another relation or property of the entity.
- A new property of an entity whose mapping lists no properties gets its column in the mapping.
- Neither the `dbType`, nor the default length 80, nor the precision of a column are written into the model (a model
  gives them in its `dbType`).
- On SQLite, an `INTEGER PRIMARY KEY` is the rowid, which numbers itself: pull works whether or not the model declares
  it `autoIncrement`.

## Preview

The gateway shows the preview of a pull before running it: how the `lambdaORM.yaml` would change (its diff). The
preview writes nothing (neither the file, nor the model in memory, nor `orm_state`):

```sh
dgw pull --dry-run              # the diff of the lambdaORM.yaml, nothing written
dgw pull --dry-run -o json      # the preview as JSON: its diff
```

## Some tables and columns

With `--entities` (or `--source`), pull reads only those tables. Over the API of management (and `createAdmin` of the
Node client), `columns` limits it to some columns of a table, `names` gives the name of a new entity or of a new
property, and `tablePrefix` is left out of the name of a new entity; all of them by the names the database has:

```typescript
await admin.command('lab', 'pull', {
	stage: 'default',
	entities: ['customers', 'legacy_notes', 'cmn_regions'],
	columns: { customers: ['tax_id'] },                         // only these: the others are neither added nor removed
	names: { legacy_notes: 'Notes', 'legacy_notes.body': 'text' }, // the name of a new entity, of a new property
	tablePrefix: 'cmn_'                                         // cmn_regions → Regions
})
```

## dgw

`dgw pull` updates the schema file (`lambdaORM.yaml`) of the workspace with the structure of the databases of the stage.
The gateway keeps what the file had (its comments too) and writes only what changed; then it serves the schema again:

```sh
dgw pull
```

| Option | Description |
|--------|-------------|
| `--stage` | Name of the stage (default: the default stage of the role). |
| `--source` | Only this source of the stage. |
| `--entities` | Only these tables, separated by commas. |
| `--keep` | Remove nothing from the model (by default pull removes the entities, properties and relations the database no longer has). |
| `--dry-run` | Show the diff and write nothing. |
| `--yes`, `-y` | Write it without asking (a pipeline). |

In the [IDE](../ide/Sources.md#pull), **pull…** shows the same preview.
| `--keep` | Remove nothing from the model (by default pull removes the entities, properties and relations the database no longer has). |

Pull also writes, in the `orm_state` folder, the model of the stage and the DDL of the pulled structure, in one folder per source.
The DDL is a record: it is not executed.

Files created:

```sh
├── orm_state
│   ├── default-model.json
│   └── default
│       └── V261202105515__pull.sql
```

Content of the generated file `V261202105515__pull.sql` (Northwind on MySQL):

```sql
CREATE TABLE IF NOT EXISTS Categories (CategoryID INTEGER  AUTO_INCREMENT,CategoryName VARCHAR(15) NOT NULL ,Description TEXT  ,Picture LONGBLOB  ,CONSTRAINT Categories_PK PRIMARY KEY (CategoryID));
CREATE TABLE IF NOT EXISTS CustomerCustomerDemo (CustomerID VARCHAR(5) NOT NULL ,CustomerTypeID VARCHAR(10) NOT NULL ,CONSTRAINT CustomerCustomerDemo_PK PRIMARY KEY (CustomerID,CustomerTypeID));
CREATE TABLE IF NOT EXISTS CustomerDemographics (CustomerTypeID VARCHAR(10) NOT NULL ,CustomerDesc TEXT  ,CONSTRAINT CustomerDemographics_PK PRIMARY KEY (CustomerTypeID));
CREATE TABLE IF NOT EXISTS Customers (CustomerID VARCHAR(5) NOT NULL ,CompanyName VARCHAR(40) NOT NULL ,ContactName VARCHAR(30)  ,ContactTitle VARCHAR(30)  ,Address VARCHAR(60)  ,City VARCHAR(15)  ,Region VARCHAR(15)  ,PostalCode VARCHAR(10)  ,Country VARCHAR(15)  ,Phone VARCHAR(24)  ,Fax VARCHAR(24)  ,CONSTRAINT Customers_PK PRIMARY KEY (CustomerID));
CREATE TABLE IF NOT EXISTS EmployeeTerritories (EmployeeID INTEGER NOT NULL ,TerritoryID VARCHAR(20) NOT NULL ,CONSTRAINT EmployeeTerritories_PK PRIMARY KEY (EmployeeID,TerritoryID));
CREATE TABLE IF NOT EXISTS Employees (EmployeeID INTEGER  AUTO_INCREMENT,LastName VARCHAR(20) NOT NULL ,FirstName VARCHAR(10) NOT NULL ,Title VARCHAR(30)  ,TitleOfCourtesy VARCHAR(25)  ,BirthDate DATETIME  ,HireDate DATETIME  ,Address VARCHAR(60)  ,City VARCHAR(15)  ,Region VARCHAR(15)  ,PostalCode VARCHAR(10)  ,Country VARCHAR(15)  ,HomePhone VARCHAR(24)  ,Extension VARCHAR(4)  ,Photo LONGBLOB  ,Notes TEXT NOT NULL ,ReportsTo INTEGER  ,PhotoPath VARCHAR(255)  ,Salary DECIMAL(10,4)  ,CONSTRAINT Employees_PK PRIMARY KEY (EmployeeID));
CREATE TABLE IF NOT EXISTS `Order Details` (OrderID INTEGER NOT NULL ,ProductID INTEGER NOT NULL ,UnitPrice DECIMAL(10,4) NOT NULL ,Quantity INTEGER NOT NULL ,Discount DECIMAL(10,4) NOT NULL ,CONSTRAINT `Order Details_PK` PRIMARY KEY (OrderID,ProductID));
CREATE TABLE IF NOT EXISTS Orders (OrderID INTEGER  AUTO_INCREMENT,CustomerID VARCHAR(5)  ,EmployeeID INTEGER  ,OrderDate DATETIME  ,RequiredDate DATETIME  ,ShippedDate DATETIME  ,ShipVia INTEGER  ,Freight DECIMAL(10,4)  ,ShipName VARCHAR(40)  ,ShipAddress VARCHAR(60)  ,ShipCity VARCHAR(15)  ,ShipRegion VARCHAR(15)  ,ShipPostalCode VARCHAR(10)  ,ShipCountry VARCHAR(15)  ,CONSTRAINT Orders_PK PRIMARY KEY (OrderID));
CREATE TABLE IF NOT EXISTS Products (ProductID INTEGER  AUTO_INCREMENT,ProductName VARCHAR(40) NOT NULL ,SupplierID INTEGER  ,CategoryID INTEGER  ,QuantityPerUnit VARCHAR(20)  ,UnitPrice DECIMAL(10,4)  ,UnitsInStock INTEGER  ,UnitsOnOrder INTEGER  ,ReorderLevel INTEGER  ,Discontinued INTEGER NOT NULL ,CONSTRAINT Products_PK PRIMARY KEY (ProductID));
CREATE TABLE IF NOT EXISTS Region (RegionID INTEGER NOT NULL ,RegionDescription VARCHAR(50) NOT NULL ,CONSTRAINT Region_PK PRIMARY KEY (RegionID));
CREATE TABLE IF NOT EXISTS Shippers (ShipperID INTEGER  AUTO_INCREMENT,CompanyName VARCHAR(40) NOT NULL ,Phone VARCHAR(24)  ,CONSTRAINT Shippers_PK PRIMARY KEY (ShipperID));
CREATE TABLE IF NOT EXISTS Suppliers (SupplierID INTEGER  AUTO_INCREMENT,CompanyName VARCHAR(40) NOT NULL ,ContactName VARCHAR(30)  ,ContactTitle VARCHAR(30)  ,Address VARCHAR(60)  ,City VARCHAR(15)  ,Region VARCHAR(15)  ,PostalCode VARCHAR(10)  ,Country VARCHAR(15)  ,Phone VARCHAR(24)  ,Fax VARCHAR(24)  ,HomePage TEXT  ,CONSTRAINT Suppliers_PK PRIMARY KEY (SupplierID));
CREATE TABLE IF NOT EXISTS Territories (TerritoryID VARCHAR(20) NOT NULL ,TerritoryDescription VARCHAR(50) NOT NULL ,RegionID INTEGER NOT NULL ,CONSTRAINT Territories_PK PRIMARY KEY (TerritoryID));
CREATE INDEX Categories_categoryName ON Categories (CategoryName);
ALTER TABLE CustomerCustomerDemo ADD CONSTRAINT CustomerCustomerDemo_customerType_FK FOREIGN KEY (CustomerTypeID) REFERENCES CustomerDemographics (CustomerTypeID);
ALTER TABLE CustomerCustomerDemo ADD CONSTRAINT CustomerCustomerDemo_customer_FK FOREIGN KEY (CustomerID) REFERENCES Customers (CustomerID);
CREATE INDEX Customers_city ON Customers (City);
CREATE INDEX Customers_companyName ON Customers (CompanyName);
CREATE INDEX Customers_postalCode ON Customers (PostalCode);
CREATE INDEX Customers_region ON Customers (Region);
ALTER TABLE EmployeeTerritories ADD CONSTRAINT EmployeeTerritories_employee_FK FOREIGN KEY (EmployeeID) REFERENCES Employees (EmployeeID);
CREATE INDEX Employees_lastName ON Employees (LastName);
CREATE INDEX Employees_postalCode ON Employees (PostalCode);
ALTER TABLE Employees ADD CONSTRAINT Employees_employee_FK FOREIGN KEY (ReportsTo) REFERENCES Employees (EmployeeID);
ALTER TABLE `Order Details` ADD CONSTRAINT `Order Details_order_FK` FOREIGN KEY (OrderID) REFERENCES Orders (OrderID);
ALTER TABLE `Order Details` ADD CONSTRAINT `Order Details_product_FK` FOREIGN KEY (ProductID) REFERENCES Products (ProductID);
CREATE INDEX Orders_orderDate ON Orders (OrderDate);
CREATE INDEX Orders_shippedDate ON Orders (ShippedDate);
CREATE INDEX Orders_shipPostalCode ON Orders (ShipPostalCode);
ALTER TABLE Orders ADD CONSTRAINT Orders_customer_FK FOREIGN KEY (CustomerID) REFERENCES Customers (CustomerID);
ALTER TABLE Orders ADD CONSTRAINT Orders_employee_FK FOREIGN KEY (EmployeeID) REFERENCES Employees (EmployeeID);
ALTER TABLE Orders ADD CONSTRAINT Orders_shipper_FK FOREIGN KEY (ShipVia) REFERENCES Shippers (ShipperID);
CREATE INDEX Products_productName ON Products (ProductName);
ALTER TABLE Products ADD CONSTRAINT Products_category_FK FOREIGN KEY (CategoryID) REFERENCES Categories (CategoryID);
ALTER TABLE Products ADD CONSTRAINT Products_supplier_FK FOREIGN KEY (SupplierID) REFERENCES Suppliers (SupplierID);
CREATE INDEX Suppliers_companyName ON Suppliers (CompanyName);
CREATE INDEX Suppliers_postalCode ON Suppliers (PostalCode);
ALTER TABLE Territories ADD CONSTRAINT Territories_region_FK FOREIGN KEY (RegionID) REFERENCES Region (RegionID);
```

See the [CLI lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/11-pull).

## From an application

`createAdmin` of the [Node client](../clients/node/index.md) runs pull on the management of the gateway:

```typescript
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'

(async () => {
	const admin = createAdmin('http://localhost:9292')
	await admin.login(apiKey(process.env.LAB_API_KEY!))
	try {
		// what pull would write in the lambdaORM.yaml: its diff
		const preview = await admin.preview('lab', 'pull', { stage: 'default' })
		console.log(preview.diff)
		// pull: the gateway writes the lambdaORM.yaml of the workspace
		const job = await admin.command('lab', 'pull', { stage: 'default' })
		console.log(job.status)
	} catch (e) {
		console.log(e)
	} finally {
		await admin.logout()
	}
})()
```

See the [Node lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/11-pull).
