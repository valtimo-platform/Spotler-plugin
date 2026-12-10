# Spotler als externe plugin

Verstuurt e-mail met een flow van Spotler Transactional (Flowmailer). Deze externe plugin staat naast de bestaande plugin; aan de bestaande plugin
verandert niets.

## Instellen

Upload de plugin onder **Externe plugins** en maak een pluginconfiguratie aan.

| Instelling | Wat het doet |
|---|---|
| **Client-ID, Account-ID en Client secret** | De gegevens van je Flowmailer-account. |
| **E-mailadres van standaardafzender** | De afzender als een e-mail er geen noemt. |
| **Naam van standaardafzender** | De naam die ontvangers bij die afzender zien. |
| **Standaardflowselector** | De flow zonder template voor mail die zonder flow wordt verstuurd, zoals mail die je proces zelf opmaakt. |

## Gebruiken met de plugin Mail

Koppel in de pluginconfiguratie van **Mail** het contract **Mail** aan je Spotler-configuratie.
Processen en bouwblokken koppel je daarna aan Mail. Vul **Standaardflowselector** in als je de actie **Mail versturen** gebruikt, en een standaardafzender als je bouwblokken geen afzender opgeven.

## Wat kan wel en niet

Wel:

- De template van een flow versturen, met eigen waarden.
- Een e-mail versturen die je proces zelf opmaakt.
- Meerdere ontvangers, CC en BCC; elke ontvanger krijgt een eigen bericht.
- Een eigen afzender.

Niet:

- Een antwoordadres.
- Bijlagen.
