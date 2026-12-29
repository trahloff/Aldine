/** Characters that HFS+ leaves out when it compares names, as git's is_hfs_dotgit has them. */
const UNSEEN = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;
export const withoutUnseen = (name: string): string => name.replace(UNSEEN, '');
