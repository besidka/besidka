CREATE TRIGGER `trg_organization_members_last_owner_role` BEFORE UPDATE OF `role` ON `organization_members`
WHEN OLD.`role` = 'owner' AND NEW.`role` <> 'owner' AND NOT EXISTS (
	SELECT 1 FROM `organization_members` WHERE `organization_id` = OLD.`organization_id` AND `role` = 'owner' AND `id` <> OLD.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'organization_last_owner');
END;
--> statement-breakpoint
CREATE TRIGGER `trg_organization_members_last_owner_delete` BEFORE DELETE ON `organization_members`
WHEN OLD.`role` = 'owner' AND EXISTS (
	SELECT 1 FROM `organizations` WHERE `id` = OLD.`organization_id`
) AND NOT EXISTS (
	SELECT 1 FROM `organization_members` WHERE `organization_id` = OLD.`organization_id` AND `role` = 'owner' AND `id` <> OLD.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'organization_last_owner');
END;
