UPDATE recovery SET next_send=$1 WHERE mailbox=$2 AND next_send=$3;
