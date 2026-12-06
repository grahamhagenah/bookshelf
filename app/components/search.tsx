import { Form, useLocation } from "react-router";

import SearchBox from "./search-box";

// Search in the header: a box with suggestions beside the wordmark, taking
// the room there is on a phone. It steps aside on the search page, which
// has its own.
export default function Search() {
  const here = useLocation().pathname === "/search";
  if (here) return null;

  return (
    <Form
      method="get"
      action="/search"
      role="search"
      className="min-w-0 flex-1 md:flex-initial md:w-full max-w-xs lg:max-w-sm"
    >
      <SearchBox variant="header" />
    </Form>
  );
}
