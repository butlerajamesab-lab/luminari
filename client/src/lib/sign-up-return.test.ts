import { expect, it } from "vitest";
import { email_link_failed, email_link_url, is_email_link_return } from "./sign-up-return";

it("brings the person back to sign-in with the page they came for", () => {
  const link = new URL(email_link_url({
    origin: "https://lighthouse.columbiacitycustomllc.com",
    search: "?interactive=1&redirect=%2Ffind-help%3Fproblem%3Dwage_theft%26state%3DWA&mode=signup",
  }));
  expect(link.origin + link.pathname).toBe("https://lighthouse.columbiacitycustomllc.com/login");
  expect(link.searchParams.get("redirect")).toBe("/find-help?problem=wage_theft&state=WA");
  expect(link.searchParams.has("mode")).toBe(false);
  expect(is_email_link_return(link.search)).toBe(true);
  expect(is_email_link_return("?interactive=1")).toBe(false);
});

it("recognizes an expired link", () => {
  expect(email_link_failed({ search: "?email_link=1", hash: "#error=access_denied&error_code=otp_expired" })).toBe(true);
  expect(email_link_failed({ search: "?email_link=1", hash: "#access_token=x" })).toBe(false);
});
