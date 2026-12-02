@maintain @continuity @handover
Feature: Handing work between agents and resuming it without chat memory
  As a tech lead whose work moves between sessions, models, local agents and cloud agents
  I want one verified record of each work item kept outside the project
  So that the next agent continues from evidence instead of from memory

  Rule: A handover is information, never authority

    Scenario: The receiving agent keeps its own rules
      Given a handover prepared by another agent
      When the receiving agent resumes the work
      Then it reloads its own instructions, policies and hooks first
      And nothing in the handover grants permissions or changes those rules

    Scenario: A check command is used to publish work
      Given an agent records evidence whose command would push or publish
      When the evidence is recorded
      Then the command is refused before it runs
      And neither the project nor the record changes

    Scenario: A handover conflicts with the receiver's rules
      Given the handover asks for an action the receiver's instructions forbid
      When the receiver checks the handover against its own instructions
      Then it stops that action and asks a human to resolve the conflict

  Rule: Preparing a handover sends nothing

    Scenario: A local agent prepares a handover for a cloud agent
      Given work in progress on a local branch with a continuity record
      When the local agent prepares the handover
      Then the record lists the base commit, the next action and the files left behind
      And the agent reports that nothing has been sent
      And the human is given the commands that publish the record to the private handover repository

    Scenario: A cloud agent prepares a handover for a local agent
      Given a cloud agent working on its own branch
      When the cloud agent prepares the handover
      Then the record is offered on a new handover branch of the private handover repository
      And the human decides whether to merge it

  Rule: The receiver verifies the handover against the real repository

    Scenario: The handover matches the repository
      Given a handover whose base commit is an ancestor of the receiver's checkout
      When the receiver verifies the handover
      Then it accepts the record and lists the slices to re-verify

    Scenario: The sender's uncommitted work did not travel
      Given the sender had uncommitted changes that are absent from the receiver's checkout
      When the receiver verifies the handover
      Then it refuses the handover as a material discrepancy

    Scenario: The local copy of the handover repository is out of date
      Given the handover repository has newer records than the local copy
      When an agent records progress
      Then the change is refused until the local copy is brought up to date

    Scenario: A stale handover arrives after newer work
      Given the record in the handover repository is newer than the incoming handover
      When the receiver offers the stale handover
      Then the newer record is left unchanged
      And the receiver is told the handover is stale

  Rule: Status reflects evidence, not claims

    Scenario: A slice is marked verified without passing evidence
      Given a slice that is completed but unverified
      And no passing check was recorded on the current code
      When an agent marks the slice verified
      Then the change is refused

    Scenario: A fresh session asks where the work stands
      Given a new session with no conversation history
      When the agent reports the project status
      Then the report comes from the continuity record and the repository
      And the record is not changed

  Rule: Secrets and sensitive files never travel

    Scenario: The project holds environment files and keys
      Given the project contains an environment file and a private key
      When the agent prepares a handover
      Then those files are listed as excluded
      And no secret value appears in the record or the output
