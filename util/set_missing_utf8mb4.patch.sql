#On 2016-12-19, patch 17 failed in staging. It was found that three tables had not been converted to utf8mb4 by inclusion in patch 12. The following script, more or less, was applied to convert them. This was not made a regular patch, since all other instances of the database were fine.
set FOREIGN_KEY_CHECKS=0;

alter table accounts convert to character set utf8mb4 collate utf8mb4_unicode_ci;
alter table listing_application_documents convert to character set utf8mb4 collate utf8mb4_unicode_ci;
alter table listing_pictures convert to character set utf8mb4 collate utf8mb4_unicode_ci;

alter table accounts 
	modify id char(20) character set utf8mb4 collate utf8mb4_unicode_ci,
	modify email varchar(255) character set utf8mb4 collate utf8mb4_unicode_ci,
	modify name varchar(255) character set utf8mb4 collate utf8mb4_unicode_ci;
	
alter table listing_application_documents 
	modify id char(20) character set utf8mb4 collate utf8mb4_unicode_ci;
	
alter table listing_pictures 
	modify id char(20) character set utf8mb4 collate utf8mb4_unicode_ci,
	modify picture_id char(20) character set utf8mb4 collate utf8mb4_unicode_ci;
	
set FOREIGN_KEY_CHECKS=1;


#That failed. The following worked, but wtf.
alter table accounts DEFAULT CHARACTER SET utf8mb4 collate utf8mb4_unicode_ci;
alter table listing_application_documents DEFAULT CHARACTER SET utf8mb4 collate utf8mb4_unicode_ci;