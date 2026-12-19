-- CreateTable
CREATE TABLE "hospital_user" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "password" TEXT NOT NULL,
    "last_login" DATETIME,
    "is_superuser" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT NOT NULL,
    "first_name" TEXT NOT NULL DEFAULT '',
    "last_name" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "is_staff" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "login_allowed" BOOLEAN NOT NULL DEFAULT true,
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "gender" TEXT,
    "phone_verified_at" DATETIME,
    "date_joined" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "role" TEXT NOT NULL DEFAULT 'patient',
    "phone" TEXT,
    "dob" DATETIME,
    "nid" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "avatar" TEXT NOT NULL DEFAULT '',
    "chamber_id" BIGINT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_user_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "hospital_chamber" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_phonechallenge" (
    "user_id" BIGINT NOT NULL PRIMARY KEY,
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "sent_at" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "hospital_phonechallenge_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "hospital_user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_department" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT 'heart-pulse',
    "is_active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "hospital_hospitalpolicy" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "default_notice_hours" INTEGER NOT NULL DEFAULT 24,
    "default_advance_days" INTEGER NOT NULL DEFAULT 60,
    "default_payment_hours" INTEGER NOT NULL DEFAULT 4,
    "default_cancel_mode" TEXT NOT NULL DEFAULT 'percent',
    "default_cancel_value" DECIMAL NOT NULL DEFAULT 10.00,
    "default_hospital_mode" TEXT NOT NULL DEFAULT 'percent',
    "default_hospital_value" DECIMAL NOT NULL DEFAULT 10.00,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "hospital_chamber" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "building" TEXT NOT NULL DEFAULT 'Building 1',
    "name" TEXT NOT NULL,
    "room_number" TEXT NOT NULL DEFAULT 'Chamber 302',
    "floor" TEXT NOT NULL DEFAULT '3rd Floor',
    "description" TEXT NOT NULL DEFAULT 'Building 1, chamber 302',
    "address" TEXT NOT NULL DEFAULT 'Mirpur, Dhaka',
    "contact_number" TEXT NOT NULL DEFAULT '+88096100016211',
    "department_id" BIGINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_chamber_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "hospital_department" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_doctorprofile" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" BIGINT NOT NULL,
    "department_id" BIGINT,
    "chamber_id" BIGINT,
    "chamber_days" TEXT NOT NULL DEFAULT '0,2',
    "gender" TEXT NOT NULL DEFAULT 'male',
    "qualifications" TEXT NOT NULL DEFAULT '',
    "designation" TEXT NOT NULL DEFAULT 'Consultant',
    "registration_number" TEXT NOT NULL DEFAULT '',
    "experience_years" INTEGER NOT NULL DEFAULT 0,
    "biography" TEXT NOT NULL DEFAULT '',
    "professional_experience" TEXT NOT NULL DEFAULT '',
    "initial_fee" DECIMAL NOT NULL DEFAULT 1000.00,
    "followup_fee" DECIMAL NOT NULL DEFAULT 800.00,
    "followup_within_days" INTEGER NOT NULL DEFAULT 30,
    "report_fee" DECIMAL NOT NULL DEFAULT 500.00,
    "report_within_days" INTEGER NOT NULL DEFAULT 30,
    "accepted_payment_methods" TEXT NOT NULL DEFAULT 'cash,online',
    "booking_window_hours" INTEGER,
    "max_patients_per_session" INTEGER NOT NULL DEFAULT 30,
    "hospital_share_mode" TEXT NOT NULL DEFAULT 'percent',
    "hospital_share_value" DECIMAL NOT NULL DEFAULT 10.00,
    "booking_notice_hours" INTEGER NOT NULL DEFAULT 24,
    "booking_advance_days" INTEGER NOT NULL DEFAULT 60,
    "payment_policy" TEXT NOT NULL DEFAULT 'on_day',
    "payment_deadline_hours" INTEGER NOT NULL DEFAULT 4,
    "cancel_fee_mode" TEXT NOT NULL DEFAULT 'percent',
    "cancel_fee_value" DECIMAL NOT NULL DEFAULT 10.00,
    "title_prefix" TEXT NOT NULL DEFAULT 'Dr.',
    "institute" TEXT NOT NULL DEFAULT '',
    "room_number" TEXT NOT NULL DEFAULT 'Chamber 302',
    "chamber_address" TEXT NOT NULL DEFAULT 'Mirpur, Dhaka',
    "contact_number" TEXT NOT NULL DEFAULT '+88096100016211',
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "hospital_doctorprofile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "hospital_user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "hospital_doctorprofile_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "hospital_department" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_doctorprofile_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "hospital_chamber" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_doctorprofile_receptionists" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "doctorprofile_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    CONSTRAINT "hospital_doctorprofile_receptionists_doctorprofile_id_fkey" FOREIGN KEY ("doctorprofile_id") REFERENCES "hospital_doctorprofile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "hospital_doctorprofile_receptionists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "hospital_user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_weeklyavailability" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "doctor_id" BIGINT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_time" DATETIME NOT NULL,
    "end_time" DATETIME NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 30,
    "minutes_per_patient" INTEGER,
    "unlimited" BOOLEAN NOT NULL DEFAULT false,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "hospital_weeklyavailability_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "hospital_doctorprofile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_appointmentslot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "doctor_id" BIGINT NOT NULL,
    "template_id" BIGINT,
    "date" DATETIME NOT NULL,
    "start_time" DATETIME NOT NULL,
    "end_time" DATETIME NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "unlimited" BOOLEAN NOT NULL DEFAULT false,
    "minutes_per_patient" INTEGER,
    "is_open" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_appointmentslot_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "hospital_doctorprofile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "hospital_appointmentslot_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "hospital_weeklyavailability" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_appointment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "reference" TEXT NOT NULL,
    "serial_number" INTEGER NOT NULL DEFAULT 1,
    "consultation_time" DATETIME,
    "consultation_minutes" INTEGER,
    "slot_id" BIGINT NOT NULL,
    "patient_id" BIGINT,
    "guest_name" TEXT NOT NULL,
    "guest_phone" TEXT NOT NULL,
    "guest_dob" DATETIME,
    "guest_age" INTEGER,
    "guest_gender" TEXT,
    "accepted_payment_methods" TEXT NOT NULL DEFAULT 'cash,online',
    "commission_mode" TEXT,
    "commission_value" DECIMAL,
    "payment_deadline_hours" INTEGER,
    "visit_type" TEXT NOT NULL DEFAULT 'first',
    "status" TEXT NOT NULL DEFAULT 'confirmed',
    "payment_status" TEXT NOT NULL DEFAULT 'unpaid',
    "payment_method" TEXT NOT NULL DEFAULT 'cash',
    "source" TEXT NOT NULL DEFAULT 'web',
    "fee" DECIMAL NOT NULL,
    "cancel_mode_snapshot" TEXT NOT NULL DEFAULT 'percent',
    "cancel_value_snapshot" DECIMAL NOT NULL DEFAULT 0.00,
    "hospital_cut" DECIMAL NOT NULL DEFAULT 0.00,
    "doctor_cut" DECIMAL NOT NULL DEFAULT 0.00,
    "payment_due_at" DATETIME,
    "notes" TEXT NOT NULL DEFAULT '',
    "cancellation_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_by_id" BIGINT,
    "created_by_id" BIGINT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "hospital_appointment_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "hospital_appointmentslot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_appointment_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "hospital_user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_appointment_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "hospital_appointment_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_paymenttransaction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "appointment_id" BIGINT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'charge',
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'initiated',
    "amount" DECIMAL NOT NULL,
    "external_id" TEXT,
    "checkout_url" TEXT,
    "gateway_session_key" TEXT,
    "validation_id" TEXT NOT NULL DEFAULT '',
    "bank_transaction_id" TEXT NOT NULL DEFAULT '',
    "refund_reference" TEXT NOT NULL DEFAULT '',
    "handled_by_id" BIGINT,
    "note" TEXT NOT NULL DEFAULT '',
    "processed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_paymenttransaction_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "hospital_appointment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_paymenttransaction_handled_by_id_fkey" FOREIGN KEY ("handled_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_refundrequest" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "appointment_id" BIGINT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by_id" BIGINT,
    "reviewed_by_id" BIGINT,
    "reason" TEXT NOT NULL DEFAULT '',
    "internal_note" TEXT NOT NULL DEFAULT '',
    "review_note" TEXT NOT NULL DEFAULT '',
    "evidence_file" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" DATETIME,
    "completed_at" DATETIME,
    CONSTRAINT "hospital_refundrequest_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "hospital_appointment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_refundrequest_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "hospital_refundrequest_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_complaint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "ticket_code" TEXT NOT NULL DEFAULT '',
    "patient_id" BIGINT NOT NULL,
    "appointment_id" BIGINT,
    "recipient_id" BIGINT,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'support',
    "message" TEXT NOT NULL,
    "attachment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "response" TEXT NOT NULL DEFAULT '',
    "admin_attachment" TEXT,
    "updated_by_id" BIGINT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "hospital_complaint_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "hospital_user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "hospital_complaint_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "hospital_appointment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "hospital_complaint_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "hospital_complaint_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_complaintmessage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "complaint_id" BIGINT NOT NULL,
    "author_id" BIGINT NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_complaintmessage_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "hospital_complaint" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "hospital_complaintmessage_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "hospital_user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hospital_auditevent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "actor_id" BIGINT,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_auditevent_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "hospital_user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "hospital_user_username_key" ON "hospital_user"("username");

-- CreateIndex
CREATE INDEX "hospital_user_role_idx" ON "hospital_user"("role");

-- CreateIndex
CREATE INDEX "hospital_user_chamber_id_idx" ON "hospital_user"("chamber_id");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_department_name_key" ON "hospital_department"("name");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_department_slug_key" ON "hospital_department"("slug");

-- CreateIndex
CREATE INDEX "hospital_chamber_department_id_idx" ON "hospital_chamber"("department_id");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_doctorprofile_user_id_key" ON "hospital_doctorprofile"("user_id");

-- CreateIndex
CREATE INDEX "hospital_doctorprofile_department_id_idx" ON "hospital_doctorprofile"("department_id");

-- CreateIndex
CREATE INDEX "hospital_doctorprofile_chamber_id_idx" ON "hospital_doctorprofile"("chamber_id");

-- CreateIndex
CREATE INDEX "hospital_doctorprofile_receptionists_doctorprofile_id_idx" ON "hospital_doctorprofile_receptionists"("doctorprofile_id");

-- CreateIndex
CREATE INDEX "hospital_doctorprofile_receptionists_user_id_idx" ON "hospital_doctorprofile_receptionists"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_doctorprofile_receptionists_doctorprofile_id_user_id_key" ON "hospital_doctorprofile_receptionists"("doctorprofile_id", "user_id");

-- CreateIndex
CREATE INDEX "hospital_weeklyavailability_doctor_id_idx" ON "hospital_weeklyavailability"("doctor_id");

-- CreateIndex
CREATE INDEX "hospital_appointmentslot_doctor_id_idx" ON "hospital_appointmentslot"("doctor_id");

-- CreateIndex
CREATE INDEX "hospital_appointmentslot_date_idx" ON "hospital_appointmentslot"("date");

-- CreateIndex
CREATE INDEX "hospital_appointmentslot_template_id_idx" ON "hospital_appointmentslot"("template_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_doctor_slot" ON "hospital_appointmentslot"("doctor_id", "date", "start_time");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_appointment_reference_key" ON "hospital_appointment"("reference");

-- CreateIndex
CREATE INDEX "hospital_appointment_slot_id_idx" ON "hospital_appointment"("slot_id");

-- CreateIndex
CREATE INDEX "hospital_appointment_patient_id_idx" ON "hospital_appointment"("patient_id");

-- CreateIndex
CREATE INDEX "hospital_appointment_guest_phone_idx" ON "hospital_appointment"("guest_phone");

-- CreateIndex
CREATE INDEX "hospital_appointment_status_idx" ON "hospital_appointment"("status");

-- CreateIndex
CREATE INDEX "hospital_appointment_payment_status_idx" ON "hospital_appointment"("payment_status");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_paymenttransaction_external_id_key" ON "hospital_paymenttransaction"("external_id");

-- CreateIndex
CREATE INDEX "hospital_paymenttransaction_appointment_id_idx" ON "hospital_paymenttransaction"("appointment_id");

-- CreateIndex
CREATE INDEX "hospital_paymenttransaction_handled_by_id_idx" ON "hospital_paymenttransaction"("handled_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_refundrequest_appointment_id_key" ON "hospital_refundrequest"("appointment_id");

-- CreateIndex
CREATE INDEX "hospital_refundrequest_requested_by_id_idx" ON "hospital_refundrequest"("requested_by_id");

-- CreateIndex
CREATE INDEX "hospital_refundrequest_reviewed_by_id_idx" ON "hospital_refundrequest"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "hospital_complaint_ticket_code_idx" ON "hospital_complaint"("ticket_code");

-- CreateIndex
CREATE INDEX "hospital_complaint_patient_id_idx" ON "hospital_complaint"("patient_id");

-- CreateIndex
CREATE INDEX "hospital_complaint_appointment_id_idx" ON "hospital_complaint"("appointment_id");

-- CreateIndex
CREATE INDEX "hospital_complaint_updated_by_id_idx" ON "hospital_complaint"("updated_by_id");

-- CreateIndex
CREATE INDEX "hospital_complaint_recipient_id_idx" ON "hospital_complaint"("recipient_id");

-- CreateIndex
CREATE INDEX "hospital_complaintmessage_complaint_id_idx" ON "hospital_complaintmessage"("complaint_id");

-- CreateIndex
CREATE INDEX "hospital_complaintmessage_author_id_idx" ON "hospital_complaintmessage"("author_id");

-- CreateIndex
CREATE INDEX "hospital_auditevent_actor_id_idx" ON "hospital_auditevent"("actor_id");
