const { initializeApp } = require('firebase-admin/app')
initializeApp()

const { sendFacilitySms }       = require('./sms/onCall')
const { sendNotificationEmail } = require('./email/onNotification')
const { birthdayReminders }     = require('./email/onBirthday')
const { sendFacilityEmail }     = require('./email/facilityEmail')
const { chatbot }               = require('./chatbot')
const backup                    = require('./backup')

exports.sendFacilitySms       = sendFacilitySms
exports.sendNotificationEmail = sendNotificationEmail
exports.birthdayReminders     = birthdayReminders
exports.sendFacilityEmail     = sendFacilityEmail
exports.chatbot               = chatbot

// Backup & recovery (see functions/backup/index.js)
exports.nightlyBackup         = backup.nightlyBackup
exports.backupNow             = backup.backupNow
exports.binTopLevelDelete     = backup.binTopLevelDelete
exports.binSubRecordDelete    = backup.binSubRecordDelete
exports.restoreDeleted        = backup.restoreDeleted
exports.searchBackup          = backup.searchBackup
exports.restoreFromBackup     = backup.restoreFromBackup
