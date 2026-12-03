// The documents of the abstract entities (docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md), on the cloud-ferretdb of
// Ilusor Cloud, once, with mongosh (the user and the password of the .env of Ilusor Cloud):
//   mongosh "mongodb://<user>:<password>@127.0.0.1:27017/" --file sql/39_entities_abstracts.mongo.js
// InstallationReports takes Schedule: scheduledStart / scheduledEnd -> scheduledStartDate / scheduledEndDate
// (scheduledTimezone, and Processes.timezone of Period, are new fields: nothing to move).
const sales = db.getSiblingDB('ilusor-sales')
const result = sales.installation_reports.updateMany(
	{ $or: [{ scheduledStart: { $exists: true } }, { scheduledEnd: { $exists: true } }] },
	{ $rename: { scheduledStart: 'scheduledStartDate', scheduledEnd: 'scheduledEndDate' } }
)
print(`installation_reports: ${result.modifiedCount} renamed`)
