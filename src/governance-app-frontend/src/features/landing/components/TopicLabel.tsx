import { Topic } from '@icp-sdk/canisters/nns';
import { isNullish } from '@dfinity/utils';
import { useTranslation } from 'react-i18next';

import { cn } from '@utils/shadcn';

type Props = {
  topic: Topic;
  /** The count of proposals in the group. A row with one proposal has no count. */
  count?: number;
};

/** The name and the one-line description of a topic, on the left of its proposals. */
export const TopicLabel = ({ topic, count }: Props) => {
  const { t } = useTranslation();
  const isGroup = !isNullish(count);

  const [label, description] = ((): [string, string?] => {
    switch (topic) {
      case Topic.Governance:
        return [t(($) => $.voting.topics.governance), t(($) => $.landing.topics.governance)];
      case Topic.SnsAndCommunityFund:
        return [
          t(($) => $.voting.topics.snsNeuronsFund),
          t(($) => $.landing.topics.snsNeuronsFund),
        ];
      case Topic.ApiBoundaryNodeManagement:
        return [
          t(($) => $.voting.topics.apiBoundaryNode),
          t(($) => $.landing.topics.apiBoundaryNode),
        ];
      case Topic.NetworkCanisterManagement:
        return [
          t(($) => $.voting.topics.applicationCanister),
          t(($) => $.landing.topics.applicationCanister),
        ];
      case Topic.ExchangeRate:
        return [t(($) => $.voting.topics.exchangeRate), t(($) => $.landing.topics.exchangeRate)];
      case Topic.IcOsVersionDeployment:
        return [
          t(($) => $.voting.topics.icOsDeployment),
          t(($) => $.landing.topics.icOsDeployment),
        ];
      case Topic.IcOsVersionElection:
        return [t(($) => $.voting.topics.icOsElection), t(($) => $.landing.topics.icOsElection)];
      case Topic.Kyc:
        return [t(($) => $.voting.topics.kyc), t(($) => $.landing.topics.kyc)];
      case Topic.NetworkEconomics:
        return [
          t(($) => $.voting.topics.networkEconomics),
          t(($) => $.landing.topics.networkEconomics),
        ];
      case Topic.NodeAdmin:
        return [t(($) => $.voting.topics.nodeAdmin), t(($) => $.landing.topics.nodeAdmin)];
      case Topic.NodeProviderRewards:
        return [
          t(($) => $.voting.topics.nodeProviderRewards),
          t(($) => $.landing.topics.nodeProviderRewards),
        ];
      case Topic.ParticipantManagement:
        return [
          t(($) => $.voting.topics.participantManagement),
          t(($) => $.landing.topics.participantManagement),
        ];
      case Topic.ProtocolCanisterManagement:
        return [
          t(($) => $.voting.topics.protocolCanister),
          t(($) => $.landing.topics.protocolCanister),
        ];
      case Topic.ServiceNervousSystemManagement:
        return [t(($) => $.voting.topics.snsManagement), t(($) => $.landing.topics.snsManagement)];
      case Topic.SubnetManagement:
        return [
          t(($) => $.voting.topics.subnetManagement),
          t(($) => $.landing.topics.subnetManagement),
        ];
      case Topic.SubnetRental:
        return [t(($) => $.voting.topics.subnetRental), t(($) => $.landing.topics.subnetRental)];
      default:
        return [t(($) => $.proposal.unknownTopic, { id: topic })];
    }
  })();

  return (
    <div className={cn('xl:pt-1 xl:pb-3.5', isGroup && 'xl:sticky xl:top-6 xl:self-start')}>
      <h3
        className={cn(
          'font-serif text-[19px] leading-tight tracking-[-0.005em] italic',
          !isGroup && 'max-xl:text-[15px]',
        )}
      >
        {label}
      </h3>
      {description && (
        <p
          className={cn(
            'mt-1 max-w-[34ch] text-[13px] leading-snug text-muted-foreground',
            !isGroup && 'max-xl:hidden',
          )}
        >
          {description}
        </p>
      )}
      {isGroup && (
        <p className="mt-2.5 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
          {count === 1
            ? t(($) => $.landing.groupCountOne)
            : t(($) => $.landing.groupCount, { count })}
        </p>
      )}
    </div>
  );
};
