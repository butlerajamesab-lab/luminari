import { expect, it } from "vitest";
import { is_front_door_open_page } from "./front-door";
import { PASSWORD_RESET_PATH, is_reset_email_return, reset_email_url, reset_link_failed, sign_in_url } from "./password-reset";

const search = "?interactive=1&redirect=%2Ffind-help%3Fstate%3DWA&mode=signup";

it("sends the reset email back to this site and keeps where the person was headed", () => {
  const link = new URL(reset_email_url({ origin: "https://lighthouse.columbiacitycustomllc.com", search }));
  expect(link.origin + link.pathname).toBe("https://lighthouse.columbiacitycustomllc.com/login/reset");
  expect(is_reset_email_return(link.search)).toBe(true);
  expect(sign_in_url(link.search)).toBe("/login?interactive=1&redirect=%2Ffind-help%3Fstate%3DWA");
});

it("recognizes an expired or used link", () => {
  expect(reset_link_failed({ search: "?step=new", hash: "#error=access_denied&error_code=otp_expired" })).toBe(true);
  expect(reset_link_failed({ search: "?step=new", hash: "#access_token=x&type=recovery" })).toBe(false);
});

it("stays open to signed-out people when the front door is on", () => {
  expect(is_front_door_open_page(PASSWORD_RESET_PATH)).toBe(true);
});
