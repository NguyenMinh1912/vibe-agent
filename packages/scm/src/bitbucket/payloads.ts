/** Minimal shapes of the Bitbucket Cloud REST API 2.0 responses we read. */

export interface BitbucketAccount {
  display_name?: string;
  nickname?: string;
  links?: { avatar?: { href?: string } };
}

export interface BitbucketPullRequest {
  id: number;
  title: string;
  /** OPEN | MERGED | DECLINED | SUPERSEDED */
  state: string;
  draft?: boolean;
  links?: { html?: { href?: string } };
  author?: BitbucketAccount | null;
  source?: { branch?: { name?: string } };
  destination?: { branch?: { name?: string } };
  created_on?: string;
  updated_on?: string;
}

/** Paginated list envelope. `size` is the grand total across all pages. */
export interface BitbucketPaginated<T> {
  values?: T[];
  size?: number;
  page?: number;
  pagelen?: number;
  next?: string;
}

/** `{ "type": "error", "error": { "message": "..." } }` */
export interface BitbucketError {
  type?: string;
  error?: { message?: string; detail?: string };
}
