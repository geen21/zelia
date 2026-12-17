import React from 'react'
import { Link } from 'react-router-dom'
import SEO from '../components/SEO'
import './Legal.css'

export default function ConditionsConfidentialite() {
  return (
    <main className="legal-page">
      <SEO
        title="CGU, CGV & Politique de confidentialité - Zélia"
        description="Conditions générales d'utilisation, conditions générales de vente et politique de confidentialité RGPD de la plateforme Zélia."
        url="https://zelia.io/legal/conditions"
      />
      <div className="legal-page__container">
        <div className="legal-page__reading">
        <header className="legal-page__hero">
          <p className="legal-page__eyebrow">Documents contractuels</p>
          <h1>CGU, CGV &amp; Politique de confidentialité</h1>
          <p className="legal-page__updated">Dernière mise à jour : 17 décembre 2026</p>
          <p className="legal-page__intro">
            Cette page présente les conditions d’utilisation de Zélia, les conditions de vente aux établissements et la politique de confidentialité, notamment les règles de partage du dossier d’orientation.
          </p>
        </header>

        <article className="legal-page__documents">
          <DocumentSection title="Conditions Générales d'Utilisation (CGU)">
            <SectionBlock title="1. Objet" content={[
              "Les présentes CGU définissent les modalités d'accès et d'utilisation de la plateforme Zélia, accessible à l'adresse zelia.io.",
              "En validant la création de son compte, l’utilisateur accepte les CGU. Cette validation ne vaut pas consentement au partage du dossier avec les écoles recommandées." ]} />
            <SectionBlock title="2. Description du service" content={[
              "Zélia est une plateforme web dédiée à l'orientation et au développement personnel des jeunes de 15 à 20 ans.",
              "Le parcours propose des activités gamifiées, des quiz, des missions, des échanges avec une IA conversationnelle et des contenus éducatifs." ]} />
            <SectionBlock title="3. Accès et inscription" content={[
              "L'accès à la version actuelle de la plateforme est gratuit.",
              "Lors de l'inscription, l'utilisateur fournit des informations exactes (nom, prénom, email, âge, etc.).",
              "Les utilisateurs de moins de 15 ans peuvent explorer la version gratuite ; l'accès aux offres payantes nécessite l'accord parental qui sera recueilli par email." ]} />
            <SectionBlock title="4. Responsabilités" content={[
              "Zélia met tout en œuvre pour proposer un service fiable et sécurisé sans garantir une disponibilité ininterrompue ni l'absence totale d'erreurs.",
              "L'utilisateur reste responsable des informations qu'il communique et des décisions prises à partir des contenus proposés.",
              "Zélia ne saurait être tenue responsable des choix d'orientation ou de formation réalisés à partir des résultats affichés." ]} />
            <SectionBlock title="5. Contenu utilisateur" content={[
              "L'utilisateur peut renseigner des réponses, commentaires ou productions dans le cadre du parcours.",
              "Tout contenu contraire à la loi ou aux valeurs de respect, d'inclusion et de bienveillance pourra être supprimé sans préavis.",
              "Aucun contenu vidéo ou média externe n'est hébergé directement par les utilisateurs." ]} />
            <SectionBlock title="6. Données personnelles" content={[
              "Les données sont collectées et traitées conformément à la Politique de confidentialité décrite ci-après.",
              "La case de partage lors de l’inscription est facultative et décochée par défaut. L’élève peut aussi activer ou retirer ce partage dans Profil → Mes autorisations, sans perdre l’accès à son bilan.",
              "Les utilisateurs disposent d'un droit d'accès, de rectification, d'opposition et de suppression de leurs données." ]} />
            <SectionBlock title="7. Sécurité et modération" content={[
              "L'équipe Zélia met en place des mesures pour garantir un environnement respectueux.",
              "Les comportements contraires aux règles internes peuvent entraîner une suspension ou une suppression du compte.",
              "Les contenus non conformes sont susceptibles d'être modérés ou supprimés." ]} />
            <SectionBlock title="8. Propriété intellectuelle" content={[
              "Tous les éléments de la plateforme (textes, logos, illustrations, code) sont protégés par les droits de propriété intellectuelle.",
              "L'utilisateur s'engage à ne pas reproduire, modifier ou redistribuer le contenu sans accord écrit." ]} />
            <SectionBlock title="9. Modification du service" content={[
              "Zélia se réserve le droit de faire évoluer à tout moment le contenu, les fonctionnalités et les modalités d'accès à ses services.",
              "Les évolutions peuvent inclure le lancement d'offres payantes ou de nouvelles fonctionnalités." ]} />
            <SectionBlock title="10. Loi applicable et juridiction" content={[
              "Les présentes CGU sont soumises au droit français.",
              "En cas de litige, compétence exclusive est attribuée aux tribunaux de Strasbourg." ]} />
          </DocumentSection>

          <DocumentSection title="Conditions Générales de Vente (CGV) - Établissements Partenaires">
            <p className="legal-callout">
              IMPORTANT : Les présentes Conditions Générales de Vente (CGV) régissent exclusivement les relations d'affaires entre la société exploitant la plateforme zélia (ci-après « zélia ») et les établissements d'enseignement supérieur post-bac (ci-après « l'Établissement » ou « le Client ») ayant souscrit aux services de mise en relation et de fourniture de leads qualifiés décrits ci-dessous.
              Conformément aux modalités opérationnelles de la plateforme zélia, l'accès au service pour les utilisateurs finaux (les élèves) est entièrement gratuit, les présents services étant exclusivement facturés aux Établissements partenaires de manière directe et hors plateforme.
            </p>
            <SectionBlock title="1. Objet des prestations et description du service" content={[
              "Les présentes CGV ont pour objet de définir les conditions contractuelles, financières et juridiques dans lesquelles zélia fournit à l'Établissement son service B2B d’intermédiation et de transmission de profils de prospects (« leads »).",
              "L’affichage d’une formation peut générer un lead dans l’espace de l’Établissement qui y est rattaché. Sans autorisation de l’élève, cette recommandation n’ouvre pas l’accès à son nom, à ses coordonnées ou à son dossier. L’Établissement ne peut consulter le dossier détaillé que si une autorisation spécifique couvre ce partage.",
              "Le service se limite strictement à la mise en relation technique : il appartient exclusivement à l’Établissement de prendre contact par la suite avec les élèves transmis afin de poursuivre les démarches de recrutement ou d'inscription." ]} />
            <SectionBlock title="2. Processus de commande et contractualisation" content={[
              "Les offres et modalités de tarification des prestations de zélia (volume de leads, critères de ciblage, récurrence) sont formalisées par le biais d'un bon de commande écrit, d'un devis ou d'un contrat de partenariat direct signé entre zélia et l'Établissement.",
              "Toute signature d'un bon de commande ou de conditions particulières par l'Établissement emporte acceptation pleine, entière et sans réserve des présentes CGV, qui prévalent sur tout autre document du Client, notamment ses conditions générales d'achat." ]} />
            <SectionBlock title="3. Conditions financières, facturation et modalités de paiement" content={[
              "Le modèle économique de zélia repose exclusivement sur des contrats de prestations de services conclus directement et hors plateforme avec les Établissements.",
              "Tarification : Les prix sont fixés dans le bon de commande ou le contrat de partenariat (généralement calculés au coût par lead transmis, sous forme de forfait mensuel ou d'abonnement annuel). Ils sont exprimés en Euros et Hors Taxes (HT), majorés de la TVA au taux en vigueur. La société se réserve le droit d’appliquer son prix pour la valeur unitaire de chaque prospect, avec son profil.",
              "La société zélia facture aussi la présence des Établissements, sur la plateforme, sous forme d’espaces de communication, via une redevance ou souscription annuelle.",
              "Facturation : Sauf mention contraire dans les conditions particulières, zélia émet une facture mensuelle correspondant aux prestations exécutées ou aux leads transmis au cours du mois écoulé.",
              "Délais de paiement : Les factures sont payables par virement bancaire ou prélèvement dans un délai de trente (30) jours à compter de leur date d'émission.",
              "Pénalités de retard : Tout retard de paiement automatique et de plein droit entraînera l'application de pénalités de retard égales à trois (3) fois le taux d'intérêt légal en vigueur, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de quarante (40) euros, sans préjudice du droit pour zélia de suspendre immédiatement l'accès au flux de données." ]} />
            <SectionBlock title="4. Droit de rétractation et résiliation" content={[
              "S'agissant d'un contrat conclu exclusivement entre professionnels (B2B), le droit de rétractation issu du Code de la consommation ne s'applique pas. Les conditions de résiliation anticipée ou de non-renouvellement sont fixées au sein du contrat de partenariat ou du bon de commande initial.",
              "En cas d'abonnement à durée indéterminée ou renouvelable par tacite reconduction, chaque partie peut y mettre fin selon le préavis écrit notifié dans les conditions particulières (par exemple, 30 jours avant l'échéance par lettre recommandée ou email avec accusé de réception). Les sommes déjà versées ou facturées pour les leads dûment transmis restent intégralement acquises à zélia." ]} />
            <SectionBlock title="5. Responsabilité et limitation de garantie" content={[
              "zélia est soumise à une stricte obligation de moyens dans le cadre de la fourniture de ses services.",
              "zélia agit en qualité de simple intermédiaire technique de mise en relation. En conséquence, zélia ne saurait être tenue responsable et n'accorde aucune garantie quant à : La véracité absolue des informations (les données de profil sont transmises « en l'état », telles qu'elles ont été renseignées par les élèves sur la plateforme. zélia ne procède à aucune vérification d'identité ni de diplômes des utilisateurs).",
              "La transformation commerciale : zélia ne garantit en aucun cas que l'élève transmis répondra aux sollicitations de l'Établissement, se présentera aux entretiens ou finalisera son inscription. Le risque de non-conversion est intégralement supporté par l'Établissement.",
              "La continuité du service : zélia ne peut être tenue responsable des interruptions temporaires de la plateforme liées à la maintenance, à des bogues, à des défaillances de serveurs tiers, ou à l'indisponibilité des solutions d'intelligence artificielle tierces (Gemini, Claude, ChatGPT) utilisées pour optimiser les parcours.",
              "En tout état de cause, si la responsabilité de zélia devait être engagée par l'Établissement, le montant total des indemnités à la charge de zélia sera strictement limité et plafonné aux sommes effectivement payées par l'Établissement à zélia au cours des trois (3) derniers mois précédant le fait générateur du litige." ]} />
            <SectionBlock title="6. Protection des données personnelles (Conformité RGPD B2B)" content={[
              "La transmission des données des élèves de la plateforme zélia vers l'Établissement s'effectue dans le strict respect du Règlement Général sur la Protection des Données (RGPD) et de la loi Informatique et Libertés.",
              "Partage d’un dossier : il repose sur l’accord préalable, spécifique et facultatif de l’élève, distinct de l’acceptation des CGU. Zélia enregistre la version de l’autorisation ainsi que les dates d’activation et de retrait. Une recommandation affichée ou un vote ne remplace pas l’accord de partage avec les écoles recommandées.",
              "Responsabilité autonome : pour ses propres usages des données reçues, notamment informer l’élève sur la formation concernée et gérer une éventuelle candidature, l’Établissement agit comme responsable de traitement indépendant.",
              "Obligations de l’Établissement : limiter l’accès aux personnes habilitées et l’usage à la mise en relation et à la candidature concernées ; informer l’élève de ses propres traitements et permettre l’exercice de ses droits ; sécuriser les données, respecter les retraits et oppositions applicables et ne pas revendre ni louer les dossiers. Toute réutilisation, notamment à des fins commerciales distinctes, doit disposer de sa propre base légale.",
              "L'Établissement garantit zélia contre toute réclamation, contrôle de la CNIL ou action judiciaire d'un élève résultant d'un mauvais usage ou d'un traitement illicite des données personnelles par l'Établissement après leur transmission." ]} />
            <SectionBlock title="7. Propriété intellectuelle" content={[
              "L'accès aux services de zélia n'emporte aucune cession de droits de propriété intellectuelle au profit de l'Établissement. Tous les éléments de la plateforme zélia (algorithmes, interfaces, contenus pédagogiques, marques, logos, concepts gamifiés) demeurent la propriété exclusive de zélia.",
              "L'Établissement s'interdit toute reproduction, extraction, rétro-ingénierie ou exploitation non autorisée des outils informatiques mis à sa disposition." ]} />
            <SectionBlock title="8. Confidentialité et références commerciales" content={[
              "Chacune des parties s'engage à conserver strictement confidentielles toutes les informations commerciales, financières, techniques ou stratégiques obtenues au cours de l'exécution du partenariat.",
              "Sauf interdiction écrite expresse, zélia est autorisée à citer le nom et à utiliser le logo de l'Établissement à titre de référence commerciale sur ses supports de communication (site internet, plaquette de présentation, réseaux professionnels)." ]} />
            <SectionBlock title="9. Règlement des litiges et réclamations" content={[
              "En cas de contestation sur l'interprétation, l'exécution ou la fin des prestations, les parties s'engagent à rechercher prioritairement une solution amiable.",
              "Toute réclamation officielle de l'Établissement doit être adressée par écrit à l'adresse électronique suivante : nicolas.wiegele@zelia.io.",
              "Le dispositif de médiation de la consommation n'étant pas applicable aux relations interprofessionnelles (B2B), les litiges qui ne pourraient être résolus à l'amiable seront portés devant la juridiction compétente." ]} />
            <SectionBlock title="10. Loi applicable et juridiction" content={[
              "Les présentes CGV et les relations contractuelles en découlant entre zélia et ses Établissements partenaires sont exclusivement soumises au droit français.",
              "EN CAS DE LITIGE ET À DÉFAUT D'ACCORD AMIABLE, COMPÉTENCE EXCLUSIVE EST ATTRIBUÉE AUX TRIBUNAUX DE STRASBOURG, NONOBSTANT PLURALITÉ DE DÉFENDEURS OU APPEL EN GARANTIE." ]} />
          </DocumentSection>

          <DocumentSection id="confidentialite" title="Politique de Confidentialité (RGPD) – Plateforme zélia">
            <SectionBlock title="1. Responsable du traitement" content={[
              "Le responsable du traitement des données est : Monsieur Nicolas WIEGELE, agissant en qualité d'éditeur de la plateforme zélia. Email de contact : nicolas.wiegele@zelia.io" ]} />
            <SectionBlock title="2. Données collectées" content={[
              "Dans le cadre de l’utilisation de la plateforme, zélia est amenée à collecter les catégories de données suivantes :",
              "Données d’identification : nom, prénom, adresse email, âge, numéro de téléphone si fournis.",
              "Données d’usage et d'orientation : réponses aux quiz, préférences d’études, compétences ciblées, contenus des missions (CV, lettres de motivation générés), historiques des parcours.",
              "Interactions avec l'IA : historiques des conversations et données textuelles échangées avec l'IA conversationnelle.",
              "Données techniques et de suivi : adresse IP, journaux de connexion, type de navigateur, formations affichées ou évaluées, version et dates d’activation et de retrait des autorisations.",
              "Données audio : enregistrements des réponses vocales (uniquement si l’élève active et utilise cette fonctionnalité optionnelle pour la prise de parole)." ]} />
            <SectionBlock title="3. Finalités du traitement" content={[
              "Les données sont collectées et traitées pour les finalités explicites suivantes :",
              "Personnaliser le parcours d’orientation, de développement personnel et de montée en compétences de l'élève.",
              "Générer des recommandations automatisées de métiers et d'études personnalisées (via l'usage d'outils d'intelligence artificielle).",
              "Assurer la mise en relation directe avec les établissements d'enseignement supérieur (écoles post-bac) partenaires, afin de permettre à ces derniers de recontacter l'élève pour l'accompagner dans son projet d'études.",
              "Assurer le bon fonctionnement technique, la sécurité et l’amélioration de la plateforme.",
              "Communiquer avec l’utilisateur concernant la gestion de son compte ou l’évolution des services.",
              "Réaliser des analyses statistiques anonymisées." ]} />
            <SectionBlock title="4. Base légale du traitement" content={[
              "La gestion du compte et la fourniture du bilan demandé reposent sur l’exécution du service ; la prévention des abus et la sécurité relèvent de l’intérêt légitime de Zélia.",
              "Le partage du dossier avec les écoles recommandées repose sur un accord spécifique, donné en cochant la case facultative à l’inscription ou en activant ce partage depuis Profil → Mes autorisations. Cocher la case confirme aussi que l’élève déclare avoir au moins 15 ans. S’inscrire, consulter son bilan ou voter sur une formation ne vaut pas accord pour ce partage.",
              "En France, pour les services en ligne directement proposés aux mineurs, lorsqu’un traitement repose sur le consentement, avant 15 ans l’accord doit être donné conjointement par l’enfant et le ou les titulaires de l’autorité parentale. L’élève de moins de 15 ans ne peut pas activer seul le partage du dossier avec les écoles recommandées." ]} />
            <SectionBlock title="5. Durée de conservation" content={[
              "Les données personnelles de l'élève sont conservées pendant une durée de trois (3) ans à compter de la dernière activité de l’utilisateur sur son compte (par exemple, sa dernière connexion). À l'issue de ce délai, les données sont soit supprimées définitivement, soit anonymisées de manière irréversible à des fins statistiques." ]} />
            <SectionBlock title="6. Hébergement et Sous-traitance" content={[
              "Les données de la plateforme sont stockées au sein de l’Union Européenne via la solution Supabase, un fournisseur d'infrastructure cloud hautement sécurisé et entièrement conforme au RGPD.",
              "Pour l’optimisation des parcours et la pertinence des résultats d'orientation, zélia utilise des API d'intelligences artificielles tierces (telles que Gemini, Claude ou ChatGPT). zélia s'assure que ces passerelles techniques sont configurées de manière sécurisée et que les données transmises aux modèles ne sont pas réutilisées par ces tiers pour l'entraînement de leurs propres algorithmes." ]} />
            <SectionBlock title="7. Partage et transfert des données (Mise en relation)" content={[
              "Aucune donnée personnelle n’est vendue ou louée à des tiers à des fins de prospection publicitaire de masse.",
              "Le dossier d’orientation comprend le nom, les coordonnées renseignées, le profil et les préférences scolaires, les réponses au questionnaire et le bilan enregistré. Avec l’autorisation facultative, les équipes habilitées des écoles rattachées aux formations recommandées et affichées peuvent le consulter directement dans leur espace pour informer l’élève et le recontacter au sujet de la formation. Aucun pouce haut n’est nécessaire. Pour les partenaires, seule l’offre de tête est sélectionnée automatiquement ; déplier les autres offres ne crée pas de nouveau partage.",
              "Sans cette autorisation, l’affichage d’une recommandation ne fournit à l’école ni le nom, ni les coordonnées, ni le dossier détaillé : elle voit une fiche sans identité pour la formation concernée. Les demandes adressées à une école et les anciens accords restent distincts. Un pouce bas retire la recommandation de l’espace école ; ce retour apparaît seulement dans l’administration de Zélia et ne retire pas une demande indépendante déjà adressée à l’établissement.",
              "Sur une fiche formation, le formulaire « Demande d’informations » envoie à Zélia le nom, l’adresse e-mail, la formation concernée et le message renseigné. Avec un accord spécifique, ces seules informations sont aussi transmises à l’établissement indiqué pour qu’il puisse répondre, sans transmission du bilan.",
              "Le numéro de téléphone du profil est facultatif. Le numéro renseigné pour un rappel avec un conseiller Zélia sert uniquement à ce rendez-vous et n’est ni transmis aux écoles ni ajouté au fichier d’agenda.",
              "Dans Profil → Mes autorisations, l’élève peut retirer séparément l’accord pour les écoles recommandées et celui pour les écoles sollicitées, ou bloquer tout partage avec un établissement. Le retrait ferme l’accès et les nouveaux exports couverts par cet accord, sans annuler les traitements déjà effectués ni rappeler les fichiers déjà téléchargés.",
              "L’établissement qui reçoit des données est responsable des traitements qu’il réalise pour son propre compte. Pour les données qu’il a déjà reçues, l’élève peut aussi exercer ses droits auprès de cet établissement. Le bilan aide à s’orienter ; il ne décide pas d’une admission." ]} />
            <SectionBlock title="8. Droits des utilisateurs" content={[
              "Conformément à la réglementation européenne (RGPD) et à la loi Informatique et Libertés, chaque utilisateur (ou son représentant légal) dispose des droits suivants sur ses données :",
              "Droit d’accès, de rectification et de mise à jour.",
              "Droit à l’effacement (droit à l’oubli) de ses données personnelles.",
              "Droit de retirer son consentement à tout moment (notamment pour stopper toute nouvelle transmission de ses données aux écoles partenaires).",
              "Droit à la limitation du traitement et droit d'opposition.",
              "Droit à la portabilité des données.",
              "Toute demande d'exercice de ces droits peut être adressée très simplement par email à : nicolas.wiegele@zelia.io. Une réponse claire et une action seront apportées dans un délai maximum de 30 jours. L'utilisateur dispose également du droit d'introduire une réclamation auprès de la CNIL (cnil.fr)." ]} />
            <SectionBlock title="9. Sécurité des données" content={[
              "L'équipe de zélia met en œuvre l'ensemble des mesures techniques (chiffrement des flux, protocoles de sécurité) et organisationnelles requises pour protéger les données contre les accès non autorisés, les pertes ou les altérations. En cas de violation avérée de données présentant un risque pour les droits et libertés, zélia s’engage à notifier l’autorité de contrôle (la CNIL) et les utilisateurs concernés dans les délais légaux." ]} />
          </DocumentSection>
        </article>

        <footer className="legal-page__nav">
          <Link to="/">Retour à l'accueil</Link>
          <span className="legal-page__nav-separator" aria-hidden="true">•</span>
          <Link to="/legal/mentions-legales">Mentions légales</Link>
        </footer>
        </div>
      </div>
    </main>
  )
}

function DocumentSection({ id, title, children }) {
  return (
    <section className="legal-document" id={id}>
      <h2>{title}</h2>
      <div className="legal-document__blocks">{children}</div>
    </section>
  )
}

function SectionBlock({ title, content }) {
  return (
    <div className="legal-block">
      <h3>{title}</h3>
      <ul>
        {content.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  )
}
