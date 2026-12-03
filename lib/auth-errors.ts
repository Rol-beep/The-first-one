export function authErrorMessage(code?: string) {
  switch (code) {
    case 'invalid_credentials': return 'Nieprawidłowy e-mail lub hasło.';
    case 'user_already_exists': case 'email_exists': return 'Konto z tym adresem e-mail już istnieje. Zaloguj się.';
    case 'weak_password': return 'Hasło jest za krótkie lub za słabe. Użyj co najmniej 8 znaków.';
    case 'email_not_confirmed': return 'Potwierdź adres e-mail, klikając link w wiadomości od Supabase.';
    case 'over_request_rate_limit': case 'over_email_send_rate_limit': return 'Za dużo prób. Odczekaj chwilę i spróbuj ponownie.';
    case 'signup_disabled': return 'Rejestracja jest obecnie wyłączona.';
    case 'email_address_invalid': return 'Wpisz poprawny adres e-mail.';
    default: return 'Nie udało się zalogować lub utworzyć konta. Sprawdź połączenie i spróbuj ponownie.';
  }
}
