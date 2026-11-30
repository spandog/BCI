-- Announcements are now saved by the push function after it has checked
-- the sender is an organiser. Nobody else may write them, because the app
-- shows any recent announcement as a pop-up card on every phone.
drop policy if exists "Anyone can post announcements" on public.bci_announcements;
